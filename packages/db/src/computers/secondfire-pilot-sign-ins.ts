import { Prisma } from "../database/client.js";
import type { PilotUsedLogin } from "./secondfire-pilot-logins.js";
import { standingPilotLogin } from "./secondfire-pilot-logins.js";

type Tx = Prisma.TransactionClient;
type Run = Parameters<typeof standingPilotLogin>[1];
type Whose = Pick<Run, "spaceId" | "userId" | "botId">;
type Login = Pick<PilotUsedLogin, "site" | "credentialId" | "savedAt">;

/** The job, held until the transaction ends, and when it was asked for. Undefined once it is over. */
async function going(tx: Tx, run: Run, job: string) {
  const [work] = await tx.$queryRaw<Array<{ at: Date }>>`
    SELECT e."createdAt" AS at FROM pilot_work w JOIN external_effects e ON e.id = w.effect_id
    WHERE w.run_id = ${run.id} AND w.effect_id = ${job} FOR KEY SHARE OF w`;
  return work;
}

/**
 * What a job may do with the sign-in of a login hangs on the job, on this very version of the login and on the
 * person's yes for good. Each is held until the transaction ends, so a Stop, a change or a no comes either before
 * all of this, and then nothing is done, or after it, and then finds what was done and takes it away. The order is
 * that of whoever ends them, so none waits for the other forever.
 */
async function held(tx: Tx, run: Run, job: string, login: Login) {
  const work = await going(tx, run, job);
  if (!work) return;
  const [saved] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM vault_credentials WHERE id = ${login.credentialId} AND origin = ${login.site}
      AND "updatedAt" AT TIME ZONE 'UTC' = ${new Date(login.savedAt)} FOR SHARE`;
  if (!saved) return;
  const [yes] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM pilot_logins WHERE space_id = ${run.spaceId} AND user_id = ${run.userId}
      AND bot_id = ${run.botId} AND credential_id = ${login.credentialId} FOR KEY SHARE`;
  const given = yes && (await standingPilotLogin(tx, run, login));
  return given && { at: work.at, yes: yes.id, given };
}
type Hold = NonNullable<Awaited<ReturnType<typeof held>>>;

/** The bot still has this login, and Pilot is still on as when the job began. */
const own = (run: Run, job: string, login: Login) => Prisma.sql`
  FROM vault_credential_bots b
  JOIN vault_credentials v ON v.id = b."credentialId" AND v.origin = ${login.site}
    AND v."updatedAt" AT TIME ZONE 'UTC' = ${new Date(login.savedAt)}
  JOIN secondfire_pilot_bots p ON p.space_id = b."spaceId" AND p.bot_id = b."botId"
  JOIN pilot_work w ON w.run_id = ${run.id} AND w.effect_id = ${job} AND w.activation = p.activation
  WHERE b."credentialId" = ${login.credentialId} AND b."spaceId" = ${run.spaceId}
    AND b."userId" = ${run.userId} AND b."botId" = ${run.botId}`;

/** Pilot is still on as when the job began, and the job is not over. */
const lives = (run: Run, job: string) => Prisma.sql`
  FROM secondfire_pilot_bots p JOIN pilot_work w ON w.run_id = ${run.id} AND w.effect_id = ${job}
    AND w.activation = p.activation
  WHERE p.space_id = ${run.spaceId} AND p.bot_id = ${run.botId}`;
const theirs = (run: Whose, site: string) => Prisma.sql`
  s.space_id = ${run.spaceId} AND s.user_id = ${run.userId} AND s.bot_id = ${run.botId}
  AND s.site = ${site}`;

/** What is there is of this very login, yes and activation. */
const same = (run: Run, job: string, login: Login, { yes }: Hold) => Prisma.sql`
  FROM (SELECT b.id, v."updatedAt" AT TIME ZONE 'UTC' AS saved_at, p.activation
    ${own(run, job, login)}) now
  WHERE s.link_id = now.id AND s.saved_at = now.saved_at AND s.activation = now.activation
    AND s.yes_id = ${yes}`;

/**
 * This job signed in with this login, on a yes for good: from now on what the site knows of it is this job's to keep.
 * What an earlier job, or the person by themselves, left stays until this one ends for sure. A later job's is not
 * touched.
 */
export async function claimPilotSignIn(tx: Tx, run: Run, job: string, login: Login) {
  const hold = await held(tx, run, job, login);
  if (!hold) return;
  await tx.$executeRaw`
    INSERT INTO pilot_sign_ins AS s
      (link_id, space_id, bot_id, user_id, saved_at, activation, yes_id, job, job_at)
    SELECT b.id, b."spaceId", b."botId", b."userId", v."updatedAt" AT TIME ZONE 'UTC', p.activation,
      ${hold.yes}, ${job}, ${hold.at}
    ${own(run, job, login)}
    ON CONFLICT (link_id) DO UPDATE SET saved_at = EXCLUDED.saved_at,
      activation = EXCLUDED.activation, yes_id = EXCLUDED.yes_id, job = EXCLUDED.job,
      job_at = EXCLUDED.job_at, updated_at = clock_timestamp(),
      ciphertext = CASE WHEN (s.saved_at, s.activation, s.yes_id)
        = (EXCLUDED.saved_at, EXCLUDED.activation, EXCLUDED.yes_id) THEN s.ciphertext END
    WHERE s.job_at <= EXCLUDED.job_at`;
}

/** What was kept of this login, for this job from now on, and since when the person allows it. */
export async function takePilotSignIn(tx: Tx, run: Run, job: string, login: Login) {
  const hold = await held(tx, run, job, login);
  if (!hold) return;
  const [row] = await tx.$queryRaw<Array<{ link: string; ciphertext: string }>>`
    UPDATE pilot_sign_ins s SET job = ${job}, job_at = ${hold.at}
    ${same(run, job, login, hold)} AND s.ciphertext IS NOT NULL AND s.job_at <= ${hold.at}
    RETURNING s.link_id AS link, s.ciphertext`;
  return row && { ...row, given: hold.given };
}

/** Whether what this job took is still its to use: opening it takes a while, and all of it may have ended since. */
export async function pilotSignInStands(tx: Tx, run: Run, job: string, login: Login) {
  const hold = await held(tx, run, job, login);
  if (!hold) return false;
  const [row] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_sign_ins s, LATERAL (SELECT 1 ${same(run, job, login, hold)}) one
    WHERE s.job = ${job} FOR KEY SHARE OF s`;
  return Boolean(row);
}

/** The sign-ins that this job may still write: of saved logins, and where the person got in by themselves. */
export async function pilotSignInsOf(db: Pick<Tx, "$queryRaw">, job: string) {
  const byPerson = await db.$queryRaw<Array<{ site: string; link?: undefined }>>`
    SELECT site FROM pilot_person_sign_ins WHERE job = ${job} ORDER BY site`;
  const logins = await db.$queryRaw<Array<Login & { link: string }>>`
    SELECT s.link_id AS link, b."credentialId", v.origin AS site,
      to_char(s.saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "savedAt"
    FROM pilot_sign_ins s JOIN vault_credential_bots b ON b.id = s.link_id
    JOIN vault_credentials v ON v.id = b."credentialId" AND v.origin IS NOT NULL
    WHERE s.job = ${job} ORDER BY s.link_id`;
  return [...byPerson, ...logins];
}

/**
 * At a sure end. Nothing is written once any of what the job had is not so any more. One site has one sign-in: this one
 * takes the place of what the person left by themselves. From then on it is no job's: this one may go on in another
 * browser, which knows nothing of it.
 */
export async function keepPilotSignIn(
  tx: Tx,
  run: Run,
  job: string,
  login: Login,
  ciphertext: string,
) {
  const hold = await held(tx, run, job, login);
  if (!hold) return;
  const kept = await tx.$executeRaw`
    UPDATE pilot_sign_ins s SET ciphertext = ${ciphertext}, job = '', updated_at = clock_timestamp()
    ${same(run, job, login, hold)} AND s.job = ${job}`;
  if (kept)
    await tx.$executeRaw`
      DELETE FROM pilot_person_sign_ins s WHERE ${theirs(run, login.site)} AND s.job_at <= ${hold.at}`;
}

/** What this job could not open just now stays for the next one. Nothing of this job is written in its place. */
export async function returnPilotSignIn(db: Pick<Tx, "$executeRaw">, job: string, site: string) {
  await db.$executeRaw`
    UPDATE pilot_sign_ins s SET job = '' FROM vault_credential_bots b, vault_credentials v
    WHERE s.job = ${job} AND b.id = s.link_id AND v.id = b."credentialId" AND v.origin = ${site}`;
  await db.$executeRaw`
    UPDATE pilot_person_sign_ins SET job = '' WHERE job = ${job} AND site = ${site}`;
}

/** What this job was given, or left, for a site. A later job's stays. */
export async function forgetPilotSignIn(db: Pick<Tx, "$executeRaw">, job: string, site: string) {
  await db.$executeRaw`
    DELETE FROM pilot_sign_ins s USING vault_credential_bots b, vault_credentials v
    WHERE s.job = ${job} AND b.id = s.link_id AND v.id = b."credentialId" AND v.origin = ${site}`;
  await db.$executeRaw`DELETE FROM pilot_person_sign_ins WHERE job = ${job} AND site = ${site}`;
}

async function dropLoginSignIns(tx: Tx, run: Whose, site: string, until = Prisma.empty) {
  await tx.$executeRaw`
    DELETE FROM pilot_sign_ins s USING vault_credential_bots b, vault_credentials v
    WHERE b.id = s.link_id AND v.id = b."credentialId" AND v.origin = ${site}
      AND s.space_id = ${run.spaceId} AND s.user_id = ${run.userId} AND s.bot_id = ${run.botId}
      ${until}`;
}

/**
 * The person had the browser of this job to themselves on this site: what it knows of them is this job's to keep. What
 * was kept before stays until this job ends for sure.
 */
export async function claimPilotPersonSignIn(tx: Tx, run: Run, job: string, site: string) {
  const work = await going(tx, run, job);
  if (!work) return;
  await tx.$executeRaw`
    INSERT INTO pilot_person_sign_ins AS s
      (space_id, user_id, bot_id, site, activation, job, job_at)
    SELECT p.space_id, ${run.userId}, p.bot_id, ${site}, p.activation, ${job}, ${work.at}
    ${lives(run, job)}
    ON CONFLICT (space_id, user_id, bot_id, site) DO UPDATE SET activation = EXCLUDED.activation,
      job = EXCLUDED.job, job_at = EXCLUDED.job_at, updated_at = clock_timestamp(),
      ciphertext = CASE WHEN s.activation = EXCLUDED.activation THEN s.ciphertext END
    WHERE s.job_at <= EXCLUDED.job_at`;
}

/** What was kept where the person signed in by themselves, for this job from now on. */
export async function takePilotPersonSignIn(tx: Tx, run: Run, job: string, site: string) {
  const work = await going(tx, run, job);
  if (!work) return;
  const [row] = await tx.$queryRaw<Array<{ ciphertext: string }>>`
    UPDATE pilot_person_sign_ins s SET job = ${job}, job_at = ${work.at}
    FROM (SELECT p.activation ${lives(run, job)}) now
    WHERE ${theirs(run, site)} AND s.activation = now.activation AND s.ciphertext IS NOT NULL
      AND s.job_at <= ${work.at}
    RETURNING s.ciphertext`;
  return row;
}

/** As `pilotSignInStands`: the person may have left the site since, or the job may be over. */
export async function pilotPersonSignInStands(tx: Tx, run: Run, job: string, site: string) {
  if (!(await going(tx, run, job))) return false;
  const [row] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_person_sign_ins s, (SELECT p.activation ${lives(run, job)}) now
    WHERE ${theirs(run, site)} AND s.activation = now.activation AND s.job = ${job}
    FOR KEY SHARE OF s`;
  return Boolean(row);
}

/**
 * At a sure end. A site the person left meanwhile has no row any more, and gets none. This one takes the place of what
 * was kept of a saved login there.
 */
export async function keepPilotPersonSignIn(
  tx: Tx,
  run: Run,
  job: string,
  site: string,
  ciphertext: string,
) {
  const work = await going(tx, run, job);
  if (!work) return;
  // In the order of whoever leaves a site, so that none of the two waits for the other forever.
  await dropLoginSignIns(
    tx,
    run,
    site,
    Prisma.sql`AND s.job_at <= ${work.at} AND EXISTS (
      SELECT 1 FROM pilot_person_sign_ins s, (SELECT p.activation ${lives(run, job)}) now
      WHERE ${theirs(run, site)} AND s.job = ${job} AND s.activation = now.activation)`,
  );
  await tx.$executeRaw`
    UPDATE pilot_person_sign_ins s
    SET ciphertext = ${ciphertext}, job = '', updated_at = clock_timestamp()
    FROM (SELECT p.activation ${lives(run, job)}) now
    WHERE ${theirs(run, site)} AND s.job = ${job} AND s.activation = now.activation`;
}

/** The sites whose sign-in is kept for this person and bot, however it got there. Never what is kept. */
export function pilotSignedInSites(
  db: Pick<Tx, "$queryRaw">,
  { spaceId, userId, botId }: Whose,
): Promise<Array<{ site: string }>> {
  return db.$queryRaw`
    SELECT site FROM pilot_person_sign_ins
    WHERE space_id = ${spaceId} AND user_id = ${userId} AND bot_id = ${botId} AND ciphertext IS NOT NULL
    UNION
    SELECT v.origin FROM pilot_sign_ins s
    JOIN vault_credential_bots b ON b.id = s.link_id
    JOIN vault_credentials v ON v.id = b."credentialId" AND v."updatedAt" AT TIME ZONE 'UTC' = s.saved_at
    WHERE s.space_id = ${spaceId} AND s.user_id = ${userId} AND s.bot_id = ${botId}
      AND v.origin IS NOT NULL AND s.ciphertext IS NOT NULL
    ORDER BY site`;
}

/** Takes away what is kept of one site. A job that is still going on has nothing to write to any more. */
export async function leavePilotSite(tx: Tx, run: Whose, site: string) {
  await dropLoginSignIns(tx, run, site);
  await tx.$executeRaw`DELETE FROM pilot_person_sign_ins s WHERE ${theirs(run, site)}`;
}

/**
 * When the keys of the vault changed: every site is signed in to anew, and nothing stays under an old key. A job that
 * is about to write waits, and then finds nothing to write to. Before a table is there, nothing is under any key.
 */
export async function emptyPilotSignIns(tx: Tx) {
  const [found] = await tx.$queryRaw<Array<{ logins: boolean; persons: boolean }>>`
    SELECT to_regclass('pilot_sign_ins') IS NOT NULL AS logins,
      to_regclass('pilot_person_sign_ins') IS NOT NULL AS persons`;
  let gone = 0;
  if (found?.logins) {
    await tx.$executeRaw`LOCK TABLE pilot_sign_ins IN SHARE ROW EXCLUSIVE MODE`;
    gone += await tx.$executeRaw`DELETE FROM pilot_sign_ins`;
  }
  if (found?.persons) {
    await tx.$executeRaw`LOCK TABLE pilot_person_sign_ins IN SHARE ROW EXCLUSIVE MODE`;
    gone += await tx.$executeRaw`DELETE FROM pilot_person_sign_ins`;
  }
  return gone;
}
