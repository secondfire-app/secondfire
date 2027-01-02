import type { PilotComputer } from "@secondfire/contracts";
import { PILOT_SITES_MAX, PilotPlanSchema } from "@secondfire/contracts";
import { ClientError, isRecord } from "@secondfire/core";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { pilotActivation } from "./secondfire-freefall-access.js";
import type { PilotAnswer } from "./secondfire-pilot-history.js";
import { recordPilotAnswer } from "./secondfire-pilot-history.js";
import type { PilotUsedLogin } from "./secondfire-pilot-logins.js";
import {
  endPilotHold,
  PILOT_HANDED,
  PILOT_HELD,
  PILOT_JOB_OPEN,
  pilotComputerIn,
  pilotKeysStay,
} from "./secondfire-pilot-sign-ins.js";

type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
type Run = { id: string; spaceId: string; userId: string; botId: string };

/**
 * Something the job did, for the person to read in `what`: never what was typed. `wrote` is that, only to recognize
 * it in what a page sends. Nobody is shown it, and it goes with the job. `sent`: it left once and the site took
 * it. `kept`: something its page wanted to send was stopped, so nobody knows whether it went through.
 * `opened`: a link opened its page, and only what that page wanted to send was stopped. `slow`: the first page was not
 * all there in time. `refused`: the site did not take the saved login.
 * `person`: here the person used the browser. What was on the page before is gone.
 * `login`: it signed in with this one, or tried.
 */
export type PilotWorkStep = {
  what: string;
  changed?: true;
  wrote?: string;
  sent?: true;
  kept?: true;
  opened?: true;
  slow?: true;
  refused?: true;
  person?: true;
  login?: PilotUsedLogin;
};
/** A job's permission as it is now. `left` is zero or less once its ten minutes are over. */
type PilotWorkGrant = {
  left: number;
  calls: number;
  sites: string[];
  steps: PilotWorkStep[];
};

/** Whether a card is still worth a yes. One answered after its ten minutes allows nothing. */
export function pilotCardOpen(request: Prisma.JsonValue) {
  const plan = PilotPlanSchema.safeParse(isRecord(request) ? request.pilot : undefined);
  return plan.success && plan.data.expiresAt > Date.now();
}

/**
 * How a job names the start it was allowed on, now that it works in a browser of its own. A version where
 * Pilot worked in the bot's own browser wrote the bare start, so neither ever goes on with a job of the other.
 */
export const inOwnBrowser = (boot: string) => `own ${boot}`;

/**
 * In the transaction that wins the answer. The first card of a job gives ten minutes from this
 * moment. A later card allows its one gesture, or one more site, and never adds time. A no ends the
 * whole job.
 */
export async function answerPilotWork(
  tx: Tx,
  run: Run & { threadId: string },
  { id, request }: { id: string; request: Prisma.JsonValue },
  answer: PilotAnswer,
) {
  const { data: plan } = PilotPlanSchema.safeParse(isRecord(request) ? request.pilot : undefined);
  if (plan) await recordPilotAnswer(tx, run, { id, plan, ...answer });
  const turnOver = async () => {
    if (plan?.signIn && plan.job)
      await endPilotHold(tx, Prisma.sql`p.run_id = ${run.id} AND p.browser->>'job' = ${plan.job}`);
  };
  if (!answer.allowed) {
    await endPilotWork(tx, [run.id]);
    return turnOver();
  }
  if (!plan) throw new ClientError("CONFLICT", "This permission for Pilot is no longer available.");
  if (plan.job) {
    // The ten minutes stood still for the person. Only the site they were asked to sign in on stays open to the job.
    if (plan.signIn)
      await tx.$executeRaw`
        UPDATE pilot_work SET sites = ARRAY[${plan.signIn.site}],
          expires_at = clock_timestamp() + ${plan.signIn.left} * interval '1 millisecond'
        WHERE run_id = ${run.id} AND effect_id = ${plan.job}`;
    if (plan.site)
      await tx.$executeRaw`
        UPDATE pilot_work SET sites = array_append(sites, ${plan.site})
        WHERE run_id = ${run.id} AND effect_id = ${plan.job} AND NOT ${plan.site} = ANY(sites)
          AND cardinality(sites) < ${PILOT_SITES_MAX}`;
    return turnOver();
  }
  // No job begins while the keys of the vault change, or were left halfway.
  const stay = await pilotKeysStay(tx);
  const saved = await tx.$executeRaw`
    INSERT INTO pilot_work
      (run_id, effect_id, space_id, user_id, bot_id, computer_id, boot, activation, sites,
        expires_at)
    SELECT r.run_id, c.effect_id, r.space_id, r.user_id, r.bot_id, r.computer_id, ${plan.boot},
      p.activation, ARRAY[${plan.site}], clock_timestamp() + interval '10 minutes'
    FROM secondfire_pilot_runs r
    JOIN secondfire_pilot_confirmations c ON c.effect_id = ${id}
    JOIN secondfire_pilot_bots p ON p.space_id = r.space_id AND p.bot_id = r.bot_id
      AND p.activation = c.activation
    WHERE r.run_id = ${run.id} AND r.space_id = ${run.spaceId} AND r.user_id = ${run.userId}
      AND r.bot_id = ${run.botId} AND r.computer_id = ${plan.computerId} AND ${inOwnBrowser("")} || r.boot = ${plan.boot}
      AND NOT r.computer ? 'listed' AND ${stay}
    ON CONFLICT (run_id) DO UPDATE SET effect_id = EXCLUDED.effect_id,
      computer_id = EXCLUDED.computer_id, boot = EXCLUDED.boot, activation = EXCLUDED.activation,
      sites = EXCLUDED.sites, calls = 0, steps = '[]', expires_at = EXCLUDED.expires_at,
      turn = EXCLUDED.turn, handed = NULL`;
  if (saved !== 1)
    throw new ClientError("CONFLICT", "This permission for Pilot is no longer available.");
}

/**
 * The permission of a job, only while its own run works on the very start of the computer it was
 * given for and under the same Pilot activation. Nothing else can read it as a yes. A job whose browser was given a
 * kept sign-in needs that yes for good too: once it is taken back, its login changed or left the bot, or the organization
 * allows none any more, the job ends. So does it once the person leaves that site.
 */
export async function pilotWorkGrant(
  db: Tx,
  run: Run,
  job: string,
  boot: string | undefined,
): Promise<PilotWorkGrant | undefined> {
  const [row] = await db.$queryRaw<Array<PilotWorkGrant & { activation: string }>>`
    SELECT w.activation, w.calls, w.sites, w.steps,
      (EXTRACT(EPOCH FROM w.expires_at - clock_timestamp()) * 1000)::float8 AS left
    FROM pilot_work w
    JOIN runs r ON r.id = w.run_id AND r."spaceId" = w.space_id AND r."userId" = w.user_id
      AND r."botId" = w.bot_id AND r.status = 'running'
    JOIN secondfire_pilot_runs s ON s.run_id = w.run_id AND s.computer_id = w.computer_id
      AND ${inOwnBrowser("")} || s.boot = w.boot
    WHERE w.run_id = ${run.id} AND w.effect_id = ${job} AND w.space_id = ${run.spaceId}
      AND w.user_id = ${run.userId} AND w.bot_id = ${run.botId} AND w.boot = ${inOwnBrowser(boot ?? "")}
      AND NOT EXISTS (SELECT 1 FROM secondfire_pilot_burned_starts b
        WHERE b.computer_id = w.computer_id AND b.boot = s.boot)
      AND (w.handed IS NULL OR w.handed = ${PILOT_HANDED.person} OR EXISTS (SELECT 1 FROM pilot_logins l
        JOIN vault_credentials v ON v.id = l.credential_id
          AND v."updatedAt" AT TIME ZONE 'UTC' = l.saved_at
        JOIN vault_credential_bots b ON b."credentialId" = v.id AND b."botId" = l.bot_id
          AND b."spaceId" = l.space_id AND b."userId" = l.user_id
        JOIN spaces p ON p.id = l.space_id
        JOIN organization o ON o.id = p."organizationId" AND o."allowPermanentApprovals"
        WHERE l.grant_id = w.handed))`;
  if (!row || (await pilotActivation(db, run))?.id !== row.activation) return;
  const { left, calls, sites, steps } = row;
  return { left: Math.floor(left), calls, sites, steps };
}

/**
 * The ten minutes of the job stand still while the person has the browser, for ten of their own. Gives back what the
 * job had left. Undefined when it was over already.
 */
export async function pausePilotWork(db: Tx, runId: string, job: string) {
  const [row] = await db.$queryRaw<Array<{ left: number }>>`
    WITH before AS (
      SELECT run_id, expires_at FROM pilot_work
      WHERE run_id = ${runId} AND effect_id = ${job} AND expires_at > clock_timestamp() FOR UPDATE)
    UPDATE pilot_work w SET expires_at = clock_timestamp() + interval '10 minutes'
    FROM before WHERE w.run_id = before.run_id
    RETURNING ceil(EXTRACT(EPOCH FROM before.expires_at - clock_timestamp()) * 1000)::float8 AS left`;
  return row && row.left > 0 ? row.left : undefined;
}

/** Whether the person was already asked to sign in by themselves in this job. It happens once. */
export async function pilotTurnTaken(db: Tx, runId: string, job: string) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT 1 FROM external_effects WHERE "runId" = ${runId}
      AND request #>> '{pilot,job}' = ${job} AND request #> '{pilot,signIn}' IS NOT NULL LIMIT 1`;
  return rows.length > 0;
}

/**
 * Which of these runs, stopped now, had asked its person to sign in, and that person still holds the screen. They held
 * it for Pilot's browser alone. A Stop answers an open card with a no before anyone reads this, and says nothing of a
 * hold. Who answered before may have taken another one since then.
 */
export async function pilotTurnScreens(db: Tx, runIds: string[]) {
  return db.$queryRaw<Array<{ runId: string; leaseId: string }>>`
    SELECT p.run_id AS "runId", c."controlLeaseId" AS "leaseId"
    FROM secondfire_pilot_runs p JOIN computers c ON ${PILOT_HELD}
    WHERE p.run_id = ANY(${runIds})
      AND (p.browser ? 'lease' AND p.browser->>'lease' IS DISTINCT FROM c."controlLeaseId") IS NOT TRUE
      AND EXISTS (
        SELECT 1 FROM external_effects e WHERE e."runId" = p.run_id AND e.kind = 'pilot_work'
          AND e.status IN ('intended', 'denied') AND e.request #> '{pilot,signIn}' IS NOT NULL
          AND e.request #>> '{pilot,job}' = p.browser->>'job')`;
}

/** What a job did so far, for its report, even once its permission no longer holds. */
export async function pilotWorkSteps(db: Tx, runId: string, job: string) {
  const [row] = await db.$queryRaw<Array<{ steps: PilotWorkStep[] }>>`
    SELECT steps FROM pilot_work WHERE run_id = ${runId} AND effect_id = ${job}`;
  return row?.steps ?? [];
}

/** Every action the person was asked about in this job, as its cards showed it. */
export async function pilotCardSteps(db: Tx, runId: string, job: string) {
  const rows = await db.$queryRaw<Array<{ pilot: unknown }>>`
    SELECT request->'pilot' AS pilot FROM external_effects
    WHERE "runId" = ${runId} AND request #>> '{pilot,job}' = ${job}`;
  return rows.flatMap(({ pilot }) => PilotPlanSchema.safeParse(pilot).data?.step ?? []);
}

export async function notePilotWork(
  db: Tx,
  runId: string,
  job: string,
  { calls = 0, step }: { calls?: number; step?: PilotWorkStep },
) {
  await db.$executeRaw`
    UPDATE pilot_work SET calls = calls + ${calls},
      steps = steps || ${JSON.stringify(step ? [step] : [])}::jsonb
    WHERE run_id = ${runId} AND effect_id = ${job}`;
}

/** Something was stopped after the last step had ended. One that surely went through stays as it is. */
export async function keepPilotStep(db: Tx, runId: string, job: string, opened?: true) {
  await db.$executeRaw`
    UPDATE pilot_work SET steps = jsonb_set(steps, ${[-1, opened ? "opened" : "kept"].map(String)}, 'true')
    WHERE run_id = ${runId} AND effect_id = ${job} AND jsonb_array_length(steps) > 0
      AND NOT steps->-1 ? 'sent' AND NOT steps->-1 ? 'changed'`;
}

/**
 * The login that this job signed in with last on a site. None once the person had the browser: how the site knows them
 * from then on is their own doing.
 */
export async function pilotUsedLogin(db: Tx, runId: string, job: string, site: string) {
  const [row] = await db.$queryRaw<Array<{ login: PilotUsedLogin }>>`
    SELECT s.step->'login' AS login
    FROM pilot_work, jsonb_array_elements(steps) WITH ORDINALITY s(step, at)
    WHERE run_id = ${runId} AND effect_id = ${job} AND s.step #>> '{login,site}' = ${site}
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(steps) WITH ORDINALITY later(step, at)
        WHERE later.at > s.at AND later.step ? 'person')
    ORDER BY s.at DESC LIMIT 1`;
  return row?.login;
}

/**
 * Whether a job has the browser of this computer. Until it is over, what any page sends there may be stopped.
 * The computer lets go by itself eleven minutes after the job's own ten, also when nobody told it to.
 * `runId`: a run that would start a job of its own there. Of two that got their yes, the first one has it.
 */
export async function pilotAtWork(db: Tx, computerId: string, runId: string | null = null) {
  const [row] = await db.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_work w JOIN runs r ON r.id = w.run_id
    WHERE w.computer_id = ${computerId} AND ${PILOT_JOB_OPEN}
      AND w.run_id IS DISTINCT FROM ${runId}
      AND NOT EXISTS (SELECT 1 FROM pilot_work own WHERE own.run_id = ${runId}
        AND (own.expires_at, own.run_id) < (w.expires_at, w.run_id))`;
  return Boolean(row);
}

/**
 * The computer Pilot has for this job, by the `start` that got it. Without one: it is about to be turned on, so the end
 * of the job looks for it even when nobody heard which it was. That is asked only within its ten minutes and while no key
 * changes, and from then on no change of the keys begins. False when the job is over, when it still has another one, and
 * for the answer to another start. `person`: it is for the person to have to themselves. `before`: an earlier job of this
 * run whose computer nobody knows to be off yet, until it is, or until this one is on: the supervisor turns it off first.
 */
export async function keepPilotBrowser(
  db: Tx,
  runId: string,
  job: string,
  start: string,
  browser?: PilotComputer,
  person?: true,
) {
  const first = browser === undefined;
  if (first && !(await pilotKeysStay(db))) return false;
  const kept = await db.$executeRaw`
    UPDATE secondfire_pilot_runs p
    SET browser = ${JSON.stringify({ ...browser, job, start, person })}::jsonb || CASE WHEN ${first}
      THEN jsonb_strip_nulls(jsonb_build_object('before',
        CASE WHEN p.browser ? 'id' THEN jsonb_build_object('job', p.browser->'job', 'id', p.browser->'id')
          ELSE p.browser->'before' END))
      ELSE '{}' END
    WHERE p.run_id = ${runId}
      AND CASE WHEN ${first}
        THEN (p.browser->>'job' = ${job} AND p.browser ? 'id') IS NOT TRUE
        ELSE p.browser->>'job' = ${job} AND p.browser->>'start' = ${start} END
      AND EXISTS (SELECT 1 FROM pilot_work w WHERE w.run_id = p.run_id AND w.effect_id = ${job}
        AND (NOT ${first} OR w.expires_at > clock_timestamp()))`;
  return kept === 1;
}

/**
 * This computer of the job is surely off. The job is over, or goes on in another one, not known yet, and one that is
 * known by now stays. So does the hold on the screen that whoever ends the person's turn still has to end.
 */
export async function leavePilotBrowser(db: Tx, runId: string, job: string, id: string) {
  await db.$executeRaw`
    UPDATE secondfire_pilot_runs SET browser = browser - ARRAY(
      SELECT jsonb_object_keys(browser) EXCEPT SELECT unnest('{job,lease}'::text[]))
    WHERE run_id = ${runId} AND browser->>'job' = ${job} AND browser->>'id' = ${id}`;
  await db.$executeRaw`
    UPDATE secondfire_pilot_runs SET browser = browser - 'before'
    WHERE run_id = ${runId} AND browser #>> '{before,id}' = ${id}`;
}

/** Also once the job has no permission any more: its end has to find it. */
export async function pilotBrowser(db: Tx, runId: string, job: string) {
  const [row] = await db.$queryRaw<Array<{ browser: PilotComputer; lease: string | null }>>`
    SELECT browser->>'lease' AS lease, ${pilotComputerIn(Prisma.sql`browser`)} AS browser FROM secondfire_pilot_runs
    WHERE run_id = ${runId} AND browser->>'job' = ${job} AND browser ? 'id'`;
  return row;
}

/** The person's own turn at the browser of a job: `id` is the card that asks them. Over once it is answered or late. */
export type PilotTurn = { id: string; runId: string; job: string; site: string; expiresAt: number };

/** Which run of the bot has this computer now, as every look at a screen reads it. */
type ScreenLease = { runId: string; fence: number; expiresAt: Date };

/**
 * Whether Pilot is on for this bot, and where it works right now for this person, while they may use it,
 * beside this computer of the bot. `turn`: the person has that browser to themselves. `theirs`: they had it, and what
 * they did there may still be in it, until it is surely gone. In one read with the `lease` that a look at any screen
 * needs, so a bot without Pilot costs its people nothing.
 */
export async function pilotBrowserOn(
  db: Tx,
  { computerId, userId, botId }: { computerId: string; userId: string; botId: string },
): Promise<{
  on: boolean;
  lease: ScreenLease | null;
  spaceId?: string;
  browser?: PilotComputer;
  turn?: PilotTurn;
  theirs?: true;
}> {
  const [row] = await db.$queryRaw<
    Array<
      { [K in keyof ScreenLease]: ScreenLease[K] | null } & {
        spaceId: string | null;
        browser: PilotComputer | null;
        activation: string | null;
        turn: PilotTurn | null;
        theirs: boolean | null;
      }
    >
  >`
    SELECT b.space_id AS "spaceId", j.browser, j.theirs, j.activation, t.turn, l."runId", l.fence,
      l."expiresAt"
    FROM (SELECT 1) one
    LEFT JOIN computer_execution_leases l
      ON l."computerId" = ${computerId} AND l."botId" = ${botId}
    LEFT JOIN secondfire_pilot_bots b ON b.bot_id = ${botId}
    LEFT JOIN LATERAL (
      SELECT ${pilotComputerIn(Prisma.sql`p.browser`)} AS browser, p.browser ? 'person' AS theirs, w.activation, w.run_id,
        w.effect_id, w.handed
      FROM pilot_work w JOIN secondfire_pilot_runs p ON p.run_id = w.run_id
      JOIN runs r ON r.id = w.run_id
      WHERE w.computer_id = ${computerId} AND w.user_id = ${userId} AND w.bot_id = b.bot_id
        AND r.status IN ('running', 'waiting_input') AND p.browser->>'job' = w.effect_id
        AND p.browser ? 'id'
        AND w.expires_at + interval '11 minutes' > clock_timestamp()
      ORDER BY w.expires_at LIMIT 1) j ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object('id', e.id, 'runId', e."runId", 'job', j.effect_id,
        'site', e.request #>> '{pilot,signIn,site}',
        'expiresAt', (e.request #>> '{pilot,expiresAt}')::float8) AS turn
      FROM external_effects e JOIN runs r ON r.id = e."runId"
      WHERE e."runId" = j.run_id AND e.kind = 'pilot_work' AND e.status = 'intended'
        AND r.status = 'waiting_input' AND e.request #>> '{pilot,job}' = j.effect_id
        AND e.request #> '{pilot,signIn}' IS NOT NULL
        AND j.handed IS DISTINCT FROM ${PILOT_HANDED.left}
        AND (e.request #>> '{pilot,expiresAt}')::float8 > EXTRACT(EPOCH FROM clock_timestamp()) * 1000
      LIMIT 1) t ON true`;
  const { spaceId, browser, activation, turn, theirs, runId, fence, expiresAt } = row!;
  const lease = runId && fence !== null && expiresAt ? { runId, fence, expiresAt } : null;
  if (!spaceId) return { on: false, lease };
  const mine =
    browser && (await pilotActivation(db, { spaceId, botId, userId }))?.id === activation;
  return {
    on: true,
    lease,
    spaceId,
    ...(mine && {
      browser,
      ...(turn && { turn }),
      ...((theirs || turn) && { theirs: true as const }),
    }),
  };
}

/**
 * One yes is for one job: once it is over, however it went, the next one asks again. A yes for good that it kept to
 * itself after its own attempt was answered is free now: see `overPilotLogin`. One whose attempt is still on its way is
 * not, since a Stop comes here before the browser is gone: see `pilotLoginTurn`.
 */
export async function endPilotWork(db: Tx, runIds: string[]) {
  await db.$executeRaw`
    UPDATE pilot_logins l SET trying = NULL FROM pilot_work w
    WHERE w.run_id = ANY(${runIds}) AND l.trying = w.effect_id
      AND w.steps @> jsonb_build_array(
        jsonb_build_object('login', jsonb_build_object('came', 'tried', 'grant', l.grant_id)))`;
  await db.$executeRaw`DELETE FROM pilot_work WHERE run_id = ANY(${runIds})`;
}

/**
 * Runs the change only while no Pilot job is open, and keeps one from beginning until it is made:
 * a yes writes its job in this table. Answers how many are open.
 */
export function whileNoPilotJob(db: PrismaClient, change: () => void) {
  return runAsSystem("change Pilot's engine while no job is open", () =>
    db.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE pilot_work IN SHARE MODE`;
      const [open] = await tx.$queryRaw<{ jobs: number }[]>`
        SELECT count(*)::int AS jobs FROM pilot_work w JOIN runs r ON r.id = w.run_id
        WHERE ${PILOT_JOB_OPEN}`;
      if (!open?.jobs) change();
      return open?.jobs ?? 0;
    }),
  );
}
