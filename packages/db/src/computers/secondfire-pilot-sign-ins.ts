import type { ComputerRef } from "@rakazo/adapter-kit";
import type { PilotComputer } from "@rakazo/contracts";
import type { Pool } from "pg";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { lockPilot } from "./secondfire-freefall-access.js";
import type { PilotUsedLogin } from "./secondfire-pilot-logins.js";
import { overPilotLogin, settlePilotLogin, standingPilotLogin } from "./secondfire-pilot-logins.js";

type Tx = Prisma.TransactionClient;
type Run = Parameters<typeof standingPilotLogin>[1];
type Whose = Pick<Run, "spaceId" | "userId" | "botId">;
type Login = Pick<PilotUsedLogin, "site" | "credentialId" | "savedAt">;

/** In `pilot_work.handed`: the browser was given what the person left by themselves, or the person left a site of the job. */
export const PILOT_HANDED = { person: "person", left: "left" } as const;

/**
 * The job, held until the transaction ends, and its turn. Undefined once it is over, or its person left a site of it:
 * a job never writes again what they took away while it was going on. Undefined too while the keys of the vault change:
 * nobody then writes, takes or hands over what is kept. Pilot of the bot comes first, as turning it off ends what is
 * kept before the job.
 */
async function going(tx: Tx, run: Run, job: string) {
  if (!(await lockPilot(tx, run, "start"))) return;
  if (!(await pilotKeysStay(tx))) return;
  const [work] = await tx.$queryRaw<Array<{ turn: bigint }>>`
    SELECT turn FROM pilot_work WHERE run_id = ${run.id} AND effect_id = ${job}
      AND handed IS DISTINCT FROM ${PILOT_HANDED.left} FOR NO KEY UPDATE`;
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

/** Pilot is still on as when the job began, and the job is not over. */
const lives = (run: Run, job: string) => Prisma.sql`
  FROM secondfire_pilot_bots p JOIN pilot_work w ON w.run_id = ${run.id} AND w.effect_id = ${job}
    AND w.activation = p.activation
  WHERE p.space_id = ${run.spaceId} AND p.bot_id = ${run.botId}`;
const theirs = (run: Whose, site: string) => Prisma.sql`
  s.space_id = ${run.spaceId} AND s.user_id = ${run.userId} AND s.bot_id = ${run.botId}
  AND s.site = ${site}`;

/** What is there is of this very login, yes and activation. */
const same = (run: Run, job: string, login: Login, { grant }: Hold) => Prisma.sql`
  FROM (SELECT b.id, v."updatedAt" AT TIME ZONE 'UTC' AS saved_at, p.activation
    ${own(run, job, login)}) now
  WHERE s.link_id = now.id AND s.saved_at = now.saved_at AND s.activation = now.activation
    AND s.grant_id = ${grant}`;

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
      (link_id, space_id, bot_id, user_id, saved_at, activation, yes_id, grant_id, job, turn)
    SELECT b.id, b."spaceId", b."botId", b."userId", v."updatedAt" AT TIME ZONE 'UTC', p.activation,
      ${hold.yes}, ${hold.grant}, ${job}, ${hold.turn}
    ${own(run, job, login)}
    ON CONFLICT (link_id) DO UPDATE SET saved_at = EXCLUDED.saved_at,
      activation = EXCLUDED.activation, yes_id = EXCLUDED.yes_id, grant_id = EXCLUDED.grant_id,
      job = EXCLUDED.job, turn = EXCLUDED.turn, updated_at = clock_timestamp(),
      ciphertext = CASE WHEN (s.saved_at, s.activation, s.grant_id)
        = (EXCLUDED.saved_at, EXCLUDED.activation, EXCLUDED.grant_id) THEN s.ciphertext END
    WHERE s.turn <= EXCLUDED.turn`;
}

/** What was kept of this login, for this job from now on, and the yes that allows it. */
export async function takePilotSignIn(tx: Tx, run: Run, job: string, login: Login) {
  const hold = await held(tx, run, job, login);
  if (!hold) return;
  const [row] = await tx.$queryRaw<Array<{ link: string; ciphertext: string }>>`
    UPDATE pilot_sign_ins s SET job = ${job}, turn = ${hold.turn}
    ${same(run, job, login, hold)} AND s.ciphertext IS NOT NULL AND s.turn <= ${hold.turn}
    RETURNING s.link_id AS link, s.ciphertext`;
  return row && { ...row, grant: hold.grant };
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
      DELETE FROM pilot_person_sign_ins s WHERE ${theirs(run, login.site)} AND s.turn <= ${hold.turn}`;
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

/**
 * What came of a login is known, or the site asks who is there once more. Unless the login surely got in, what the site
 * knew of this browser is worth nothing, and `settlePilotLogin` says what becomes of the yes for good. All or nothing,
 * so that no job after this one goes by a yes, or a sign-in, that was left behind.
 */
export async function settlePilotSignIn(
  prisma: Pick<PrismaClient, "$transaction">,
  run: Whose & { id: string },
  job: string,
  site: string,
  used?: PilotUsedLogin,
) {
  await prisma.$transaction((tx) => settle(tx, run, job, site, used));
}
async function settle(
  tx: Tx,
  run: Whose & { id: string },
  job: string,
  site: string,
  used?: PilotUsedLogin,
) {
  if (used) await settlePilotLogin(tx, run, job, used);
  if (used?.came !== "confirmed") await forgetPilotSignIn(tx, job, site);
}

/**
 * The attempt of this job is over, however it went: all that came of it is written at once, and the next login may go
 * by that yes. `came` is missing when nothing left. `turned`: see `overPilotLogin`. `wrong`: its page says that it did
 * not get in, which is no refusal of the site, but counts as a doubt.
 */
export async function endPilotAttempt(
  prisma: Pick<PrismaClient, "$transaction">,
  run: Whose & { id: string },
  job: string,
  used: PilotUsedLogin,
  { turned, wrong }: { turned?: string; wrong?: boolean } = {},
) {
  const { came, site } = used;
  await prisma.$transaction(async (tx) => {
    const got = came === "tried" || came === "confirmed";
    await overPilotLogin(tx, run, job, used, got ? (turned ?? null) : undefined);
    if (came && (came !== "tried" || wrong)) await settle(tx, run, job, site, used);
  });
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
      (space_id, user_id, bot_id, site, activation, job, turn)
    SELECT p.space_id, ${run.userId}, p.bot_id, ${site}, p.activation, ${job}, ${work.turn}
    ${lives(run, job)}
    ON CONFLICT (space_id, user_id, bot_id, site) DO UPDATE SET activation = EXCLUDED.activation,
      job = EXCLUDED.job, turn = EXCLUDED.turn, updated_at = clock_timestamp(),
      ciphertext = CASE WHEN s.activation = EXCLUDED.activation THEN s.ciphertext END
    WHERE s.turn <= EXCLUDED.turn`;
}

/** What was kept where the person signed in by themselves, for this job from now on. */
export async function takePilotPersonSignIn(tx: Tx, run: Run, job: string, site: string) {
  const work = await going(tx, run, job);
  if (!work) return;
  const [row] = await tx.$queryRaw<Array<{ ciphertext: string }>>`
    UPDATE pilot_person_sign_ins s SET job = ${job}, turn = ${work.turn}
    FROM (SELECT p.activation ${lives(run, job)}) now
    WHERE ${theirs(run, site)} AND s.activation = now.activation AND s.ciphertext IS NOT NULL
      AND s.turn <= ${work.turn}
    RETURNING s.ciphertext`;
  return row;
}

/** As `handPilotSignIn`: the person may have left the site since, or the job may be over. */
export async function handPilotPersonSignIn(tx: Tx, run: Run, job: string, site: string) {
  if (!(await going(tx, run, job))) return false;
  const [row] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_person_sign_ins s, (SELECT p.activation ${lives(run, job)}) now
    WHERE ${theirs(run, site)} AND s.activation = now.activation AND s.job = ${job}
    FOR KEY SHARE OF s`;
  if (!row) return false;
  await tx.$executeRaw`UPDATE pilot_work SET handed = ${PILOT_HANDED.person} WHERE run_id = ${run.id}`;
  return true;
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
    Prisma.sql`AND s.turn <= ${work.turn} AND EXISTS (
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

/** A browser that a person has to themselves on a site they left. `card`: what still asks them to sign in there. */
type PilotLeft = {
  runId: string;
  job: string;
  computer: ComputerRef;
  boot: string;
  browser: PilotComputer;
  start: string | null;
  card: string | null;
};

/**
 * Takes away what is kept of one site. A job that is going on there ends at its next step, and writes nothing, whether
 * or not its browser was given that: it may be about to keep a new one. The job comes first, as for whoever hands it
 * over. From then on no turn of the person goes on there: gives back what is to be closed of it now.
 */
export async function leavePilotSite(tx: Tx, run: Whose, site: string): Promise<PilotLeft[]> {
  await tx.$executeRaw`
    UPDATE pilot_work SET handed = ${PILOT_HANDED.left}
    WHERE space_id = ${run.spaceId} AND user_id = ${run.userId} AND bot_id = ${run.botId}
      AND ${site} = ANY(sites)`;
  await dropLoginSignIns(tx, run, site);
  await tx.$executeRaw`DELETE FROM pilot_person_sign_ins s WHERE ${theirs(run, site)}`;
  return tx.$queryRaw<PilotLeft[]>`
    SELECT w.run_id AS "runId", w.effect_id AS job, p.computer, p.boot,
      p.browser - 'job' - 'person' - 'start' AS browser, p.browser->>'start' AS start, e.id AS card
    FROM pilot_work w JOIN secondfire_pilot_runs p ON p.run_id = w.run_id
      AND p.browser->>'job' = w.effect_id AND p.browser ? 'person' AND p.browser ? 'id'
    LEFT JOIN external_effects e ON e."runId" = w.run_id AND e.kind = 'pilot_work'
      AND e.status = 'intended' AND e.request #>> '{pilot,job}' = w.effect_id
      AND e.request #> '{pilot,signIn}' IS NOT NULL
    WHERE w.space_id = ${run.spaceId} AND w.user_id = ${run.userId} AND w.bot_id = ${run.botId}
      AND ${site} = ANY(w.sites)`;
}

/**
 * Every use of what is kept holds this shared, and a change of the keys holds it alone, from before the first key
 * changes until the last one did. The connection that took it holds it, so it goes with whoever dies.
 */
const USES = "pilot_key_changes";
/** One change of the keys at a time, whichever command makes it. */
const CHANGES = "content_key_changes";

/** Whether nobody changes the keys, and nobody does before this transaction ends. It never waits for them. */
export async function pilotKeysStay(tx: Tx) {
  const [lock] = await tx.$queryRaw<Array<{ held: boolean }>>`
    SELECT pg_try_advisory_xact_lock_shared(hashtext(${USES})) AS held`;
  return Boolean(lock?.held);
}

/**
 * Takes away all that is kept, and ends the jobs whose browser was given some at their next step. Before the tables
 * are there, nothing is under any key.
 */
async function emptyPilotSignIns(tx: Tx) {
  const [found] = await tx.$queryRaw<Array<{ logins: boolean; persons: boolean }>>`
    SELECT to_regclass('pilot_sign_ins') IS NOT NULL AS logins,
      to_regclass('pilot_person_sign_ins') IS NOT NULL AS persons`;
  // In the order of whoever leaves a site.
  if (found?.persons)
    await tx.$executeRaw`
      UPDATE pilot_work SET handed = ${PILOT_HANDED.left} WHERE handed IS NOT NULL`;
  let gone = found?.logins ? await tx.$executeRaw`DELETE FROM pilot_sign_ins` : 0;
  if (found?.persons) gone += await tx.$executeRaw`DELETE FROM pilot_person_sign_ins`;
  return gone;
}

/**
 * Before any key of the vault changes. Another change that is going on is not waited for: this one is refused. Every
 * use that began is waited for, and none begins until `leave`. Then all that is kept goes, so nothing is ever left
 * under an old key, also when this change breaks off halfway: whoever makes it again starts from here.
 * `broke`: the lock went with its connection, so the change has to stop. `end` tells how much went, once it is sure
 * that the lock was there all the time.
 */
export async function beginPilotKeyChange(
  prisma: Pick<PrismaClient, "$transaction">,
  pool: Pool,
  broke: (error: Error) => void,
) {
  const lock = await pool.connect();
  lock.on("error", broke);
  // Closing the connection lets go of all it holds.
  const leave = () => lock.release(true);
  try {
    await lock.query("BEGIN");
    await lock.query("SET LOCAL idle_in_transaction_session_timeout = 0");
    const { rows } = await lock.query<{ held: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtext($1)) AS held",
      [CHANGES],
    );
    if (!rows[0]?.held)
      throw new Error("another command is changing the keys; run this one again once it is over");
    await lock.query("SELECT pg_advisory_xact_lock(hashtext($1))::text", [USES]);
    const gone = await prisma.$transaction(emptyPilotSignIns);
    return {
      leave,
      end: async () => {
        await lock.query("SELECT 1");
        return gone;
      },
    };
  } catch (error) {
    leave();
    throw error;
  }
}
