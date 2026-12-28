import type { ComputerRef } from "@secondfire/adapter-kit";
import type { PilotComputer } from "@secondfire/contracts";
import { ACTIVE_RUN_STATUSES } from "@secondfire/core";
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
 * a job never writes again what they took away while it was going on. Undefined too once the keys of the vault change,
 * which only a job that lasted too long can see. Pilot of the bot comes first, as turning it off ends what is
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
 * A login was refused, or nobody knows what came of it, or the site asks who is there once more. Then what the site knew
 * of this browser is worth nothing, and `settlePilotLogin` says what becomes of the yes for good. All or nothing, so
 * that no job after this one goes by a yes, or a sign-in, that was left behind.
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
  await forgetPilotSignIn(tx, job, site);
}

/**
 * The attempt of this job is over, however it went: all that came of it is written at once, and the next login may go
 * by that yes. `came` is missing when nothing left. `wrong`: its page asks for the password again, which is no refusal
 * of the site, but counts as a doubt.
 */
export async function endPilotAttempt(
  prisma: Pick<PrismaClient, "$transaction">,
  run: Whose & { id: string },
  job: string,
  used: PilotUsedLogin,
  wrong?: boolean,
) {
  const { came, site } = used;
  await prisma.$transaction(async (tx) => {
    await overPilotLogin(tx, run, job, used);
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

/** Pilot's computer alone, of what `secondfire_pilot_runs.browser` says beside it. */
export const pilotComputerIn = (browser: Prisma.Sql) =>
  Prisma.sql`${browser} - '{job,person,start,lease}'::text[]`;

/** The hold that the person of this run has on the screen of its computer: `p` is the run, and `c` the computer. */
export const PILOT_HELD = Prisma.sql`c.id = p.computer_id AND c."controlHolder" = 'user'
  AND c."controlLeaseId" IS NOT NULL AND c."controlUserId" = p.user_id`;

/**
 * The turn of the person at this browser is over, whoever ends it: writes down the hold they have on the screen now, if
 * any. Only the first time, because whoever ends it once more ends that very hold, and none they took since then.
 * `p` is the run. The job comes first, as for whoever leaves a site.
 */
export const endPilotHold = (tx: Pick<Tx, "$executeRaw">, which: Prisma.Sql) => tx.$executeRaw`
  UPDATE secondfire_pilot_runs p
  SET browser = p.browser || jsonb_build_object('lease',
    (SELECT c."controlLeaseId" FROM computers c WHERE ${PILOT_HELD}))
  WHERE ${which} AND NOT p.browser ? 'lease'`;

/**
 * A browser that a person has to themselves on a site they left. `card`: what still asks them to sign in there.
 * `lease`: the hold on the screen that they had when their turn ended. One that they took since then is another one.
 */
type PilotLeft = {
  runId: string;
  job: string;
  computer: ComputerRef;
  boot: string;
  browser: PilotComputer;
  start: string | null;
  card: string | null;
  lease: string | null;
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
  const there = Prisma.sql`w.run_id = p.run_id AND w.effect_id = p.browser->>'job'
    AND p.browser ? 'person' AND p.browser ? 'id' AND w.space_id = ${run.spaceId}
    AND w.user_id = ${run.userId} AND w.bot_id = ${run.botId} AND ${site} = ANY(w.sites)`;
  await endPilotHold(tx, Prisma.sql`EXISTS (SELECT 1 FROM pilot_work w WHERE ${there})`);
  return tx.$queryRaw<PilotLeft[]>`
    SELECT w.run_id AS "runId", w.effect_id AS job, p.computer, p.boot,
      ${pilotComputerIn(Prisma.sql`p.browser`)} AS browser, p.browser->>'start' AS start, e.id AS card,
      p.browser->>'lease' AS lease
    FROM pilot_work w JOIN secondfire_pilot_runs p ON ${there}
    LEFT JOIN external_effects e ON e."runId" = w.run_id AND e.kind = 'pilot_work'
      AND e.status = 'intended' AND e.request #>> '{pilot,job}' = w.effect_id
      AND e.request #> '{pilot,signIn}' IS NOT NULL`;
}

/** When a job stops counting, whatever became of it. `pilotAtWork` says why eleven minutes. */
const COUNTS_UNTIL = Prisma.sql`w.expires_at + interval '11 minutes'`;
/**
 * A job that has a browser, or may still get one: `w` is its work and `r` its run, also while that waits for its turn
 * after the yes.
 */
export const PILOT_JOB_OPEN = Prisma.sql`r.status = ANY(${[...ACTIVE_RUN_STATUSES]}::text[])
  AND ${COUNTS_UNTIL} > clock_timestamp()`;

/** Held shared by whoever starts a job or writes what is kept, and alone by a change of the keys while it begins. */
const USES = "pilot_key_changes";
/** One change of the keys at a time, whichever command makes it. */
const CHANGES = "content_key_changes";
/** What a command also brings to an end, beside itself: what it does as well, or takes back. */
const ENDS: Readonly<Record<string, readonly string[]>> = {
  migrate: ["decrypt"],
  decrypt: ["migrate"],
  "rotate --reencrypt": ["rotate", "reencrypt"],
};

/** Whether no change of the keys is going on or was left halfway, and none begins before this transaction ends. */
export async function pilotKeysStay(tx: Pick<Tx, "$queryRaw">) {
  const [lock] = await tx.$queryRaw<Array<{ held: boolean }>>`
    SELECT pg_try_advisory_xact_lock_shared(hashtext(${USES})) AS held`;
  if (!lock?.held) return false;
  // Asked by itself, so that it sees what a change wrote just before it let go.
  const rows = await tx.$queryRaw<
    unknown[]
  >`SELECT 1 FROM pilot_key_change WHERE unfinished = '{}'`;
  return rows.length > 0;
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

/** Before its table is there, Pilot starts no job at all. */
async function canClose(db: Pick<Tx, "$queryRaw">) {
  const [found] = await db.$queryRaw<Array<{ there: boolean }>>`
    SELECT to_regclass('pilot_key_change') IS NOT NULL AS there`;
  return Boolean(found?.there);
}

/**
 * Closes Pilot for this command, and says how much of what was kept went. Refused while a job is open, so no job ever
 * goes on across a change. A job that died stops counting by itself, and a computer still to be turned off never counts.
 */
async function closePilot(tx: Tx, command: string) {
  if (!(await canClose(tx))) return emptyPilotSignIns(tx);
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${USES}))::text`;
  const [open] = await tx.$queryRaw<Array<{ jobs: number; until: string }>>`
    SELECT count(*)::int AS jobs,
      to_char(max(${COUNTS_UNTIL}) AT TIME ZONE 'UTC', 'HH24:MI:SS') AS until
    FROM pilot_work w JOIN runs r ON r.id = w.run_id WHERE ${PILOT_JOB_OPEN}`;
  if (open?.jobs)
    throw new Error(
      `Pilot is at work (open jobs: ${open.jobs}), so no key was changed. Stop these jobs in their chats or wait until they are over, then run this command again. A job that a server left behind stops counting by itself, at ${open.until} UTC as things stand.`,
    );
  await tx.$executeRaw`
    UPDATE pilot_key_change SET unfinished = array_append(array_remove(unfinished, ${command}), ${command})`;
  return emptyPilotSignIns(tx);
}

/**
 * Before any key of the vault changes. Another change that is going on is not waited for: this one is refused. Then
 * Pilot closes, and all that is kept goes, so nothing is ever left under an old key. Pilot opens again only at `end`,
 * of this command or of one that `ENDS` it: when this one breaks off, `leave` says what to run.
 * `broke`: the lock went with its connection, so the change has to stop.
 */
export async function beginPilotKeyChange(
  prisma: PrismaClient,
  pool: Pool,
  command: string,
  broke: (error: Error) => void,
) {
  const lock = await pool.connect();
  lock.on("error", broke);
  let over = false;
  const leave = () => {
    // Closing the connection lets go of all it holds.
    lock.release(true);
    if (over) return "";
    const back = Object.keys(ENDS).find(
      (other) => other !== command && ENDS[other]?.includes(command),
    );
    return `Pilot starts no job until this change is finished. Run "${command}" again${back ? `, or "${back}"` : ""}.\n`;
  };
  try {
    await lock.query("BEGIN");
    await lock.query("SET LOCAL idle_in_transaction_session_timeout = 0");
    const { rows } = await lock.query<{ held: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtext($1)) AS held",
      [CHANGES],
    );
    if (!rows[0]?.held)
      throw new Error("another command is changing the keys; run this one again once it is over");
    const gone = await prisma.$transaction((tx) => closePilot(tx, command), { timeout: 60_000 });
    return {
      gone,
      leave,
      end: async () => {
        await lock.query("SELECT 1");
        const ended = [command, ...(ENDS[command] ?? [])];
        if (await canClose(prisma))
          await prisma.$executeRaw`
            UPDATE pilot_key_change
            SET unfinished = ARRAY(SELECT one FROM unnest(unfinished) one WHERE one <> ALL(${ended}))`;
        over = true;
      },
    };
  } catch (error) {
    leave();
    throw error;
  }
}

/** The commands that began to change the keys and did not finish. */
export async function unfinishedPilotKeyChanges(prisma: PrismaClient) {
  if (!(await canClose(prisma))) return [];
  const [row] = await prisma.$queryRaw<Array<{ unfinished: string[] }>>`
    SELECT unfinished FROM pilot_key_change`;
  return row?.unfinished ?? [];
}
