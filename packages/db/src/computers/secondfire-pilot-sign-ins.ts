import { Prisma } from "../database/client.js";
import type { PilotUsedLogin } from "./secondfire-pilot-logins.js";
import { standingPilotLogin } from "./secondfire-pilot-logins.js";

type Tx = Prisma.TransactionClient;
type Run = Parameters<typeof standingPilotLogin>[1];
type Whose = Pick<Run, "spaceId" | "userId" | "botId">;
type Login = Pick<PilotUsedLogin, "site" | "credentialId" | "savedAt">;

/**
 * What a job may do with the sign-in of a login hangs on four things, read in one statement with what it does: the
 * bot still has this very version of the login, Pilot is still on as when the job began, the job is not over, and,
 * for what is there already, no later job took it.
 */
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

/**
 * This job signed in with this login. With a yes for good, what the site knows of it is this job's to keep from now on.
 * What an earlier job, or the person by themselves, left for this site is gone either way.
 */
export async function claimPilotSignIn(tx: Tx, run: Run, job: string, login: Login) {
  await tx.$executeRaw`
    DELETE FROM pilot_person_sign_ins s
    WHERE ${theirs(run, login.site)} AND EXISTS (SELECT 1 ${lives(run, job)})`;
  if (!(await standingPilotLogin(tx, run, login))) return;
  await tx.$executeRaw`
    INSERT INTO pilot_sign_ins (link_id, space_id, bot_id, user_id, saved_at, activation, job)
    SELECT b.id, b."spaceId", b."botId", b."userId", v."updatedAt" AT TIME ZONE 'UTC', p.activation, ${job}
    ${own(run, job, login)}
    ON CONFLICT (link_id) DO UPDATE SET saved_at = EXCLUDED.saved_at,
      activation = EXCLUDED.activation, job = EXCLUDED.job, ciphertext = NULL,
      updated_at = clock_timestamp()`;
}

/** What was kept of this login, for this job alone from now on. Of another version of it nothing is left. */
export async function takePilotSignIn(tx: Tx, run: Run, job: string, login: Login) {
  await tx.$executeRaw`
    DELETE FROM pilot_sign_ins s USING vault_credential_bots b, vault_credentials v,
      secondfire_pilot_bots p
    WHERE b.id = s.link_id AND b."credentialId" = ${login.credentialId}
      AND b."spaceId" = ${run.spaceId} AND b."userId" = ${run.userId} AND b."botId" = ${run.botId}
      AND v.id = b."credentialId" AND p.space_id = s.space_id AND p.bot_id = s.bot_id
      AND (v."updatedAt" AT TIME ZONE 'UTC' <> s.saved_at OR p.activation <> s.activation)`;
  if (!(await standingPilotLogin(tx, run, login))) return;
  const [row] = await tx.$queryRaw<Array<{ link: string; ciphertext: string }>>`
    UPDATE pilot_sign_ins s SET job = ${job}
    FROM (SELECT b.id, v."updatedAt" AT TIME ZONE 'UTC' AS saved_at, p.activation
      ${own(run, job, login)}) now
    WHERE s.link_id = now.id AND s.saved_at = now.saved_at AND s.activation = now.activation
      AND s.ciphertext IS NOT NULL
    RETURNING s.link_id AS link, s.ciphertext`;
  return row;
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

/** At a sure end. Nothing is written once any of what the job had is not so any more. */
export async function keepPilotSignIn(
  tx: Tx,
  run: Run,
  job: string,
  login: Login,
  ciphertext: string,
) {
  if (!(await standingPilotLogin(tx, run, login))) return;
  await tx.$executeRaw`
    UPDATE pilot_sign_ins s SET ciphertext = ${ciphertext}, updated_at = clock_timestamp()
    FROM (SELECT b.id, v."updatedAt" AT TIME ZONE 'UTC' AS saved_at, p.activation
      ${own(run, job, login)}) now
    WHERE s.link_id = now.id AND s.job = ${job} AND s.saved_at = now.saved_at
      AND s.activation = now.activation`;
}

/** What this job was given, or left, for a site. A later job's stays. */
export async function forgetPilotSignIn(db: Pick<Tx, "$executeRaw">, job: string, site: string) {
  await db.$executeRaw`
    DELETE FROM pilot_sign_ins s USING vault_credential_bots b, vault_credentials v
    WHERE s.job = ${job} AND b.id = s.link_id AND v.id = b."credentialId" AND v.origin = ${site}`;
  await db.$executeRaw`DELETE FROM pilot_person_sign_ins WHERE job = ${job} AND site = ${site}`;
}

/** One site has one sign-in: whichever is newer, in this job, takes the place of the other. */
async function dropLoginSignIns(tx: Tx, run: Whose, site: string, job = Prisma.empty) {
  await tx.$executeRaw`
    DELETE FROM pilot_sign_ins s USING vault_credential_bots b, vault_credentials v
    WHERE b.id = s.link_id AND v.id = b."credentialId" AND v.origin = ${site}
      AND s.space_id = ${run.spaceId} AND s.user_id = ${run.userId} AND s.bot_id = ${run.botId}
      ${job}`;
}

/** The person had the browser of this job to themselves on this site: what it knows of them is this job's to keep. */
export async function claimPilotPersonSignIn(tx: Tx, run: Run, job: string, site: string) {
  await dropLoginSignIns(tx, run, site, Prisma.sql`AND EXISTS (SELECT 1 ${lives(run, job)})`);
  await tx.$executeRaw`
    INSERT INTO pilot_person_sign_ins (space_id, user_id, bot_id, site, activation, job)
    SELECT p.space_id, ${run.userId}, p.bot_id, ${site}, p.activation, ${job} ${lives(run, job)}
    ON CONFLICT (space_id, user_id, bot_id, site) DO UPDATE SET activation = EXCLUDED.activation,
      job = EXCLUDED.job, ciphertext = NULL, updated_at = clock_timestamp()`;
}

/** What was kept where the person signed in by themselves, for this job alone from now on. */
export async function takePilotPersonSignIn(tx: Tx, run: Run, job: string, site: string) {
  const [row] = await tx.$queryRaw<Array<{ ciphertext: string }>>`
    UPDATE pilot_person_sign_ins s SET job = ${job} FROM (SELECT p.activation ${lives(run, job)}) now
    WHERE ${theirs(run, site)} AND s.activation = now.activation AND s.ciphertext IS NOT NULL
    RETURNING s.ciphertext`;
  return row;
}

/** At a sure end. A site the person left meanwhile has no row any more, and gets none. */
export async function keepPilotPersonSignIn(
  tx: Tx,
  run: Run,
  job: string,
  site: string,
  ciphertext: string,
) {
  await tx.$executeRaw`
    UPDATE pilot_person_sign_ins s SET ciphertext = ${ciphertext}, updated_at = clock_timestamp()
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

/** When the keys of the vault change: every site is signed in to anew, and nothing stays under an old key. */
export async function emptyPilotSignIns(db: Pick<Tx, "$executeRaw">) {
  return (
    (await db.$executeRaw`DELETE FROM pilot_sign_ins`) +
    (await db.$executeRaw`DELETE FROM pilot_person_sign_ins`)
  );
}
