import { Prisma } from "../database/client.js";
import type { PilotUsedLogin } from "./secondfire-pilot-logins.js";
import { standingPilotLogin } from "./secondfire-pilot-logins.js";

type Tx = Prisma.TransactionClient;
type Run = Parameters<typeof standingPilotLogin>[1];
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

/**
 * This job signed in with this login, on a yes for good: from now on what the site knows of it is this job's to keep.
 * What an earlier job left is gone.
 */
export async function claimPilotSignIn(tx: Tx, run: Run, job: string, login: Login) {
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
}

/** When the keys of the vault change: every site is signed in to anew, and nothing stays under an old key. */
export const emptyPilotSignIns = (db: Pick<Tx, "$executeRaw">) =>
  db.$executeRaw`DELETE FROM pilot_sign_ins`;
