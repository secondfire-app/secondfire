import { Prisma } from "../database/client.js";
import { lockPilot } from "./secondfire-freefall-access.js";
import type { PilotUsedLogin } from "./secondfire-pilot-logins.js";
import { standingPilotLogin } from "./secondfire-pilot-logins.js";

type Tx = Prisma.TransactionClient;
type Run = Parameters<typeof standingPilotLogin>[1];
type Login = Pick<PilotUsedLogin, "site" | "credentialId" | "savedAt">;

/**
 * What a job may do with the sign-in of a login hangs on the job, on this very version of the login and on the
 * person's yes for good. Each is held until the transaction ends, so a Stop, a change or a no comes either before
 * all of this, and then nothing is done, or after it, and then finds what was done and takes it away. The order is
 * that of whoever ends them, so none waits for the other forever: Pilot of the bot first, as turning it off ends
 * the kept sign-ins before the job.
 */
async function held(tx: Tx, run: Run, job: string, login: Login) {
  if (!(await lockPilot(tx, run, "start"))) return;
  const [work] = await tx.$queryRaw<Array<{ turn: bigint }>>`
    SELECT turn FROM pilot_work WHERE run_id = ${run.id} AND effect_id = ${job} FOR NO KEY UPDATE`;
  if (!work) return;
  const [saved] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM vault_credentials WHERE id = ${login.credentialId} AND origin = ${login.site}
      AND "updatedAt" AT TIME ZONE 'UTC' = ${new Date(login.savedAt)} FOR SHARE`;
  if (!saved) return;
  const [yes] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM pilot_logins WHERE space_id = ${run.spaceId} AND user_id = ${run.userId}
      AND bot_id = ${run.botId} AND credential_id = ${login.credentialId} FOR SHARE`;
  const given = yes && (await standingPilotLogin(tx, run, login));
  return given && { turn: work.turn, yes: yes.id, ...given };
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

/** What is there is of this very login, yes and activation. */
const same = (run: Run, job: string, login: Login, { grant }: Hold) => Prisma.sql`
  FROM (SELECT b.id, v."updatedAt" AT TIME ZONE 'UTC' AS saved_at, p.activation
    ${own(run, job, login)}) now
  WHERE s.link_id = now.id AND s.saved_at = now.saved_at AND s.activation = now.activation
    AND s.grant_id = ${grant}`;

/**
 * This job signed in with this login, on a yes for good: from now on what the site knows of it is this job's to keep.
 * What an earlier job left stays until this one ends for sure. A later job's is not touched.
 */
export async function claimPilotSignIn(tx: Tx, run: Run, job: string, login: Login) {
  const hold = await held(tx, run, job, login);
  if (!hold) return;
  await tx.$executeRaw`
    INSERT INTO pilot_sign_ins AS s
      (link_id, space_id, bot_id, user_id, saved_at, activation, yes_id, grant_id, job, turn)
    SELECT b.id, b."spaceId", b."botId", b."userId", v."updatedAt" AT TIME ZONE 'UTC', p.activation,
      ${hold.yes}, ${hold.grant}, ${job}, ${hold.turn}
    ${own(run, job, login)}
    ON CONFLICT (link_id) DO UPDATE SET saved_at = EXCLUDED.saved_at,
      activation = EXCLUDED.activation, yes_id = EXCLUDED.yes_id, grant_id = EXCLUDED.grant_id,
      job = EXCLUDED.job, turn = EXCLUDED.turn, updated_at = clock_timestamp(),
      ciphertext = CASE WHEN (s.saved_at, s.activation, s.grant_id)
        = (EXCLUDED.saved_at, EXCLUDED.activation, EXCLUDED.grant_id) THEN s.ciphertext END
    WHERE s.turn < EXCLUDED.turn OR s.job = EXCLUDED.job`;
}

/** What was kept of this login, for this job from now on, and the yes that allows it. */
export async function takePilotSignIn(tx: Tx, run: Run, job: string, login: Login) {
  const hold = await held(tx, run, job, login);
  if (!hold) return;
  const [row] = await tx.$queryRaw<Array<{ link: string; ciphertext: string }>>`
    UPDATE pilot_sign_ins s SET job = ${job}, turn = ${hold.turn}
    ${same(run, job, login, hold)} AND s.ciphertext IS NOT NULL
      AND (s.turn < ${hold.turn} OR s.job = ${job})
    RETURNING s.link_id AS link, s.ciphertext`;
  return row && { ...row, since: hold.since, grant: hold.grant };
}

/**
 * Right before the browser of the job gets what it took: opening it takes a while, and all of it may have ended since,
 * or the person may have said another yes. From here on the job hangs on this very yes, see `pilotWorkGrant`: one taken
 * back later finds the sign-in in the browser, and ends the job. False when it is not to be given.
 */
export async function handPilotSignIn(tx: Tx, run: Run, job: string, login: Login, grant: string) {
  const hold = await held(tx, run, job, login);
  if (hold?.grant !== grant) return false;
  const [row] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_sign_ins s, LATERAL (SELECT 1 ${same(run, job, login, hold)}) one
    WHERE s.job = ${job} FOR KEY SHARE OF s`;
  if (!row) return false;
  await tx.$executeRaw`UPDATE pilot_work SET handed = ${grant} WHERE run_id = ${run.id}`;
  return true;
}

/** The sign-ins that this job may still write. */
export function pilotSignInsOf(db: Pick<Tx, "$queryRaw">, job: string) {
  return db.$queryRaw<Array<Login & { link: string }>>`
    SELECT s.link_id AS link, b."credentialId", v.origin AS site,
      to_char(s.saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "savedAt"
    FROM pilot_sign_ins s JOIN vault_credential_bots b ON b.id = s.link_id
    JOIN vault_credentials v ON v.id = b."credentialId" AND v.origin IS NOT NULL
    WHERE s.job = ${job} ORDER BY s.link_id`;
}

/** At a sure end. Nothing is written once any of what the job had is not so any more. */
export async function keepPilotSignIn(
  tx: Tx,
  run: Run,
  job: string,
  login: Login,
  ciphertext: string,
) {
  const hold = await held(tx, run, job, login);
  if (!hold) return;
  await tx.$executeRaw`
    UPDATE pilot_sign_ins s SET ciphertext = ${ciphertext}, updated_at = clock_timestamp()
    ${same(run, job, login, hold)} AND s.job = ${job}`;
}

/** What this job was given, or left, for a site. A later job's stays. */
export async function forgetPilotSignIn(db: Pick<Tx, "$executeRaw">, job: string, site: string) {
  await db.$executeRaw`
    DELETE FROM pilot_sign_ins s USING vault_credential_bots b, vault_credentials v
    WHERE s.job = ${job} AND b.id = s.link_id AND v.id = b."credentialId" AND v.origin = ${site}`;
}

/**
 * When the keys of the vault changed: every site is signed in to anew, and nothing stays under an old key. A job that
 * is about to write waits, and then finds nothing to write to. Before this table is there, nothing is under any key.
 */
export async function emptyPilotSignIns(tx: Tx) {
  const [found] = await tx.$queryRaw<Array<{ there: boolean }>>`
    SELECT to_regclass('pilot_sign_ins') IS NOT NULL AS there`;
  if (!found?.there) return 0;
  await tx.$executeRaw`LOCK TABLE pilot_sign_ins IN SHARE ROW EXCLUSIVE MODE`;
  return tx.$executeRaw`DELETE FROM pilot_sign_ins`;
}
