import type { PilotHistoryEntry, PilotPlan } from "@secondfire/contracts";
import { PilotHistoryEntrySchema } from "@secondfire/contracts";
import type { Prisma } from "../database/client.js";

type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
type Run = { id: string; spaceId: string; userId: string; botId: string; threadId: string };
type Result = PilotHistoryEntry["result"] | "started";

/** Longer names are cut: this is a list to look through, and the card had the whole. */
const CONTROL_MAX = 240;
const short = (name: string) =>
  name.length > CONTROL_MAX ? `${name.slice(0, CONTROL_MAX - 1)}…` : name;

/** What a card asked about, as one line of the history. */
function asked({ step, job, site }: PilotPlan) {
  if (!step) return { action: job ? "site" : "job", control: "", site: site! } as const;
  const { gesture, name, login, draft } = step;
  const action = login ? "login" : draft ? "send" : gesture.kind;
  return { action, control: login ? "" : short(name), site: step.site } as const;
}

export type PilotAnswer = { allowed: boolean; by: string; expired?: boolean };

/**
 * The answer to a card, in the transaction that wins it. Only the person who asked for the work
 * can say yes; anyone who may answer in that chat can say no.
 */
export async function recordPilotAnswer(
  tx: Tx,
  run: Run,
  { id, plan, by, allowed, expired }: { id: string; plan: PilotPlan } & PilotAnswer,
) {
  // What the person did with the browser is told by `notePilotPerson`, once they had it.
  if (plan.signIn) return;
  const { action, control, site } = asked(plan);
  // Nobody said no. What waited on the computer is told once the computer says what became of it.
  if (expired) {
    if (plan.step)
      await insertUnderJob(
        tx,
        { id, runId: run.id, job: plan.job!, action, control, site },
        plan.step.hand ? "started" : "skipped",
      );
    return;
  }
  await tx.$executeRaw`
    INSERT INTO pilot_history (id, space_id, thread_id, run_id, user_id, bot_id, site, action,
      control, result, consent, confirmed_by, confirmed_at)
    VALUES (${id}, ${run.spaceId}, ${run.threadId}, ${run.id}, ${run.userId}, ${run.botId}, ${site},
      ${action}, ${control}, ${allowed ? "allowed" : "refused"}, ${plan.step ? "step" : "job"},
      ${by}, clock_timestamp())
    ON CONFLICT (id) DO NOTHING`;
}

/**
 * A normal gesture, or a login with a standing yes, written down before it can reach the page. The
 * yes is the one its job started with, or the standing one.
 */
export async function startPilotAction(
  db: Tx,
  {
    id,
    runId,
    job,
    action,
    control,
    site,
    standing,
  }: {
    id: string;
    runId: string;
    job: string;
    action: PilotHistoryEntry["action"];
    control: string;
    site: string;
    standing?: Date;
  },
) {
  return db.$executeRaw`
    INSERT INTO pilot_history (id, space_id, thread_id, run_id, user_id, bot_id, site, action,
      control, result, consent, confirmed_by, confirmed_at)
    SELECT ${id}, space_id, thread_id, run_id, user_id, bot_id, ${site}, ${action},
      ${short(control)}, 'started', ${standing ? "always" : "job"}, confirmed_by,
      COALESCE(${standing ?? null}::timestamptz, confirmed_at)
    FROM pilot_history WHERE id = ${job} AND run_id = ${runId} AND result <> 'refused'`;
}

type UnderJob = Omit<Parameters<typeof startPilotAction>[1], "standing">;

/** A line nobody gave a yes of its own: it goes with the one that started the job. */
function insertUnderJob(db: Tx, line: UnderJob, result: Result) {
  return db.$executeRaw`
    INSERT INTO pilot_history (id, space_id, thread_id, run_id, user_id, bot_id, site, action,
      control, result, consent, confirmed_by, confirmed_at)
    SELECT ${line.id}, space_id, thread_id, run_id, user_id, bot_id, ${line.site}, ${line.action},
      ${short(line.control)}, ${result}, 'job', confirmed_by, confirmed_at
    FROM pilot_history WHERE id = ${line.job} AND run_id = ${line.runId}
    ON CONFLICT (id) DO NOTHING`;
}

/** What Pilot did to a site as the job ended, once the computer confirmed it. */
export const notePilotEnd = (
  db: Tx,
  line: Pick<UnderJob, "id" | "runId" | "job" | "site"> & { action: "closed" | "dropped" },
) => insertUnderJob(db, { ...line, control: "" }, "done");

/** `settlePilotLogin` ended the yes for good to the saved login of this site by its count. */
export const notePilotYesEnded = (db: Tx, line: Pick<UnderJob, "id" | "runId" | "job" | "site">) =>
  insertUnderJob(db, { ...line, action: "login", control: YES_ENDED }, "skipped");

/** The person got the browser of a job to use it by themselves. `id`: the card that asked them. */
export const notePilotPerson = (
  db: Tx,
  { id, runId, job, site }: { id: string; runId: string; job: string; site: string },
) => db.$executeRaw`
  INSERT INTO pilot_history (id, space_id, thread_id, run_id, user_id, bot_id, site, action,
    result, consent, confirmed_by, confirmed_at, by_person)
  SELECT ${id}, space_id, thread_id, run_id, user_id, bot_id, ${site}, 'open', 'done', 'job', user_id,
    clock_timestamp(), true
  FROM pilot_history WHERE id = ${job} AND run_id = ${runId}
  ON CONFLICT (id) DO NOTHING`;

/** Whether a job was allowed and nobody closed it yet. */
export async function pilotJobOpen(db: Tx, runId: string, job: string) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_history WHERE id = ${job} AND run_id = ${runId} AND result = 'allowed'`;
  return rows.length > 0;
}

/** The job is closed for good. Its line stays where its yes was. */
export const finishPilotJob = (db: Tx, runId: string, job: string) => db.$executeRaw`
  UPDATE pilot_history SET result = 'done'
  WHERE id = ${job} AND run_id = ${runId} AND result = 'allowed'`;

/**
 * Something came of the last action of a job after its gesture had ended. What was already told as sent,
 * or as uncertain, stays. `opened`: only the page that a link, or the job itself, had opened was stopped.
 */
export async function amendPilotAction(
  db: Tx,
  runId: string,
  job: string,
  result: "opened" | "stopped" | "uncertain",
) {
  const from = {
    opened: ["done"],
    stopped: ["done", "opened"],
    uncertain: ["done", "opened", "stopped", "held"],
  }[result];
  await db.$executeRaw`
    UPDATE pilot_history SET result = ${result}
    WHERE result = ANY(${from}) AND id = (
      SELECT id FROM pilot_history
      WHERE run_id = ${runId} AND action NOT IN ('job', 'site', 'closed', 'dropped') AND NOT by_person
        AND result NOT IN ('allowed', 'started', 'refused', 'skipped', 'asked', 'expired', 'moved')
        AND at >= (SELECT at FROM pilot_history WHERE id = ${job} AND run_id = ${runId})
        -- Before the person had the browser, everything had its end already.
        AND NOT EXISTS (SELECT 1 FROM external_effects e WHERE e."runId" = ${runId}
          AND e.request #>> '{pilot,job}' = ${job} AND e.request #> '{pilot,signIn}' IS NOT NULL
          AND e."createdAt" AT TIME ZONE 'UTC' > at)
      ORDER BY at DESC, id DESC LIMIT 1)`;
}

/**
 * Neither a page that was opened nor a saved login has a control. A word of ours stands there to say more: the page was
 * not all there in time, beside whatever was stopped, or the yes for good to the login ended. A version of before never
 * shows the control of these, so it goes on telling the rest.
 */
const SLOW = "slow";
const YES_ENDED = "yes ended";

/** How one line ended. `started` goes in before the press of a card, so a crash cannot hide it. */
export async function markPilotAction(
  db: Tx,
  runId: string,
  id: string,
  result: Result,
  slow?: boolean,
) {
  await db.$executeRaw`
    UPDATE pilot_history SET result = ${result}, at = clock_timestamp(),
      control = CASE WHEN ${Boolean(slow)} AND action = 'open' THEN ${SLOW} ELSE control END
    WHERE id = ${id} AND run_id = ${runId} AND result IN ('allowed', 'started')`;
}

/** Whether this run already signed in on this site, or tried: a wrong password is never sent twice. */
export async function pilotLoginTried(db: Tx, runId: string, site: string) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_history
    WHERE run_id = ${runId} AND site = ${site} AND action = 'login'
      AND result IN ('started', 'done', 'stopped', 'held', 'uncertain')
    LIMIT 1`;
  return rows.length > 0;
}

/** Whether something sent on this site in the last day may have left without anyone knowing. */
export async function pilotSendInDoubt(db: Tx, run: Omit<Run, "threadId">, site: string) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_history
    WHERE space_id = ${run.spaceId} AND user_id = ${run.userId} AND bot_id = ${run.botId}
      AND site = ${site} AND run_id <> ${run.id}
      AND result IN ('started', 'stopped', 'uncertain', 'halfway')
      AND at > clock_timestamp() - interval '1 day'
    LIMIT 1`;
  return rows.length > 0;
}

/**
 * What Pilot did in one run, in order. The caller has already checked that this person can read
 * the conversation, and a run of any other one has no line here.
 */
export async function pilotHistory(
  db: Tx,
  { spaceId, threadId, runId }: { spaceId: string; threadId: string; runId: string },
): Promise<PilotHistoryEntry[]> {
  const rows = await db.$queryRaw<
    Array<
      Omit<PilotHistoryEntry, "at" | "confirmedAt" | "byPerson" | "slow" | "yesEnded"> & {
        at: Date;
        confirmedAt: Date;
        byPerson: boolean;
      }
    >
  >`
    SELECT h.id, h.run_id AS "runId", h.at, h.site, h.action, h.control, h.consent,
      h.by_person AS "byPerson",
      -- Work that is over and never said how this ended leaves an end nobody knows.
      CASE WHEN h.result = 'started' AND r.status <> 'running' THEN 'uncertain'
        ELSE h.result END AS result,
      u.name AS "confirmedBy", h.confirmed_at AS "confirmedAt"
    FROM pilot_history h
    JOIN runs r ON r.id = h.run_id
    LEFT JOIN "user" u ON u.id = h.confirmed_by
    WHERE h.space_id = ${spaceId} AND h.thread_id = ${threadId} AND h.run_id = ${runId}
    ORDER BY h.at, h.id LIMIT 500`;
  return rows.flatMap(({ byPerson, ...row }) => {
    // An earlier version has a word of its own for this, and writes it again whenever somebody goes back to it.
    const before = (row.action as string) === "always";
    const yesEnded = before || (row.action === "login" && row.control === YES_ENDED);
    const entry = PilotHistoryEntrySchema.safeParse({
      ...row,
      ...(byPerson && { byPerson }),
      ...(before && { action: "login", result: "skipped" }),
      ...(["open", "login"].includes(row.action) && { control: "" }),
      ...(row.action === "open" && row.control === SLOW && { slow: true }),
      ...(yesEnded && { yesEnded: true }),
      at: row.at.toISOString(),
      confirmedAt: row.confirmedAt.toISOString(),
    });
    // A later version may have left a line that this one has no words for. The others are still told.
    return entry.success ? [entry.data] : [];
  });
}
