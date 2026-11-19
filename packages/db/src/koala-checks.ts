import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";

/** Koala fork: storage for checks and their results. Every call runs in the caller's tenant. */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export type KoalaCheckScope = { spaceId: string; userId: string };
export type KoalaCheckPerson = { userId: string; name: string };

export type KoalaCheckRow = {
  id: string;
  spaceId: string;
  botId: string;
  situation: string;
  expectedRule: string;
  createdByUserId: string | null;
  createdByName: string;
  sourceMessageId: string | null;
  ruleRemembered?: boolean | null;
  ruleTimezone?: string | null;
  active: boolean;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
};

export type KoalaCheckResultRow = {
  id: string;
  checkId: string;
  spaceId: string;
  botId: string;
  checkRevision: number;
  launchedByUserId: string | null;
  launchedByName: string;
  seriesId: string | null;
  position: number;
  status: "queued" | "running" | "done";
  verdict: "passed" | "failed" | "error" | null;
  reason: string | null;
  response: string | null;
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  promptVersion: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
};

export type KoalaCheckModelUsed = {
  provider: string;
  id: string;
  thinkingLevel: string | null;
};

export type KoalaCheckFinish = {
  verdict: "passed" | "failed" | "error";
  reason: string;
  response: string | null;
  model: KoalaCheckModelUsed | null;
  promptVersion: string | null;
};

export type KoalaCheckSeriesRow = {
  id: string;
  startedByUserId: string | null;
  startedByName: string;
  total: number;
  done: number;
  runningCheckId: string | null;
};

const HOUR_MS = 60 * 60 * 1_000;
/** Usage rows of a try carry `operationId` = this prefix + the result id. */
export const KOALA_CHECK_USAGE_PREFIX = "koala-check:";
const USAGE_PREFIX = KOALA_CHECK_USAGE_PREFIX;

const CHECK_COLUMNS = Sql.sql`c.id, c."spaceId", c."botId", c.situation, c."expectedRule",
  c."createdByUserId", c."createdByName", c."sourceMessageId", c."ruleRemembered", c."ruleTimezone", c.active, c.revision,
  c."createdAt", c."updatedAt"`;
const RESULT_COLUMNS = (withResponse: boolean) => Sql.sql`r.id, r."checkId", r."spaceId",
  r."botId", r."checkRevision", r."launchedByUserId", r."launchedByName", r."seriesId",
  r.position, r.status, r.verdict, r.reason, ${withResponse ? Sql.sql`r.response` : Sql.sql`NULL::text AS response`},
  r."modelProvider", r."modelId", r."thinkingLevel", r."promptVersion", r."createdAt",
  r."startedAt", r."finishedAt"`;

async function openCheck(db: Tx, row: KoalaCheckRow) {
  const fields = koalaText(db, "koala_checks", row.id, row.spaceId);
  return {
    ...row,
    situation: await fields.open("situation", row.situation),
    expectedRule: await fields.open("expectedRule", row.expectedRule),
  };
}
async function openResult(db: Db, row: KoalaCheckResultRow) {
  const fields = koalaText(db, "koala_check_results", row.id, row.spaceId);
  return {
    ...row,
    reason: await fields.open("reason", row.reason),
    response: await fields.open("response", row.response),
  };
}

// Serializes writes that count before they insert: per agent for the active cap and series,
// per person for the hourly limit. Transaction-scoped, so a crash never leaves one held.
async function lock(tx: Tx, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}

export async function listKoalaChecks(
  db: Tx,
  scope: KoalaCheckScope,
  botId: string,
  limit: number,
): Promise<KoalaCheckRow[]> {
  // Only active checks reach the screen, and an agent never has more than `limit` of them.
  const rows = await db.$queryRaw<KoalaCheckRow[]>`SELECT ${CHECK_COLUMNS} FROM koala_checks c
    WHERE c."spaceId" = ${scope.spaceId} AND c."botId" = ${botId} AND c.active
    ORDER BY c."createdAt" DESC, c.id DESC
    LIMIT ${limit}`;
  return Promise.all(rows.map((row) => openCheck(db, row)));
}

export async function findKoalaCheck(
  db: Tx,
  scope: KoalaCheckScope,
  checkId: string,
): Promise<KoalaCheckRow | null> {
  const [row] = await db.$queryRaw<KoalaCheckRow[]>`SELECT ${CHECK_COLUMNS} FROM koala_checks c
    WHERE c.id = ${checkId} AND c."spaceId" = ${scope.spaceId}`;
  return row ? openCheck(db, row) : null;
}

/**
 * Per check, for its current text only: the latest finished result, the latest `passed` or
 * `failed` one, and the one waiting or running.
 */
export async function koalaCheckOutcomes(
  db: Db,
  scope: KoalaCheckScope,
  checkIds: readonly string[],
  withResponse: boolean,
): Promise<{
  latest: Map<string, KoalaCheckResultRow>;
  lastVerdict: Map<string, KoalaCheckResultRow>;
  open: Map<string, KoalaCheckResultRow>;
}> {
  const empty = { latest: new Map(), lastVerdict: new Map(), open: new Map() };
  if (!checkIds.length) return empty;
  const ids = Sql.join([...checkIds]);
  const pick = (filter: Sql.Sql) =>
    db.$queryRaw<KoalaCheckResultRow[]>`
    SELECT DISTINCT ON (r."checkId") ${RESULT_COLUMNS(withResponse)}
    FROM koala_check_results r
    JOIN koala_checks c ON c.id = r."checkId" AND c.revision = r."checkRevision"
    WHERE r."spaceId" = ${scope.spaceId} AND r."checkId" IN (${ids}) AND ${filter}
    ORDER BY r."checkId", r."createdAt" DESC, r.id DESC`.then((rows) =>
      Promise.all(rows.map((row) => openResult(db, row))),
    );
  const [latest, lastVerdict, open] = await Promise.all([
    pick(Sql.sql`r.status = 'done'`),
    pick(Sql.sql`r.status = 'done' AND r.verdict IN ('passed', 'failed')`),
    pick(Sql.sql`r.status IN ('queued', 'running')`),
  ]);
  const byCheck = (rows: KoalaCheckResultRow[]) => new Map(rows.map((row) => [row.checkId, row]));
  return { latest: byCheck(latest), lastVerdict: byCheck(lastVerdict), open: byCheck(open) };
}

export async function findKoalaCheckResult(
  db: Db,
  scope: KoalaCheckScope,
  resultId: string,
): Promise<KoalaCheckResultRow | null> {
  const [row] = await db.$queryRaw<KoalaCheckResultRow[]>`
    SELECT ${RESULT_COLUMNS(true)} FROM koala_check_results r
    WHERE r.id = ${resultId} AND r."spaceId" = ${scope.spaceId}`;
  return row ? openResult(db, row) : null;
}

async function countActive(tx: Tx, scope: KoalaCheckScope, botId: string) {
  const [row] = await tx.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n
    FROM koala_checks WHERE "spaceId" = ${scope.spaceId} AND "botId" = ${botId} AND active`;
  return row?.n ?? 0;
}

/** "full" when the agent already has `maxActive` active checks. */
export function createKoalaCheck(
  db: Db,
  scope: KoalaCheckScope,
  input: Parameters<typeof createKoalaCheckInTransaction>[2],
  maxActive: number,
) {
  return db.$transaction((tx) => createKoalaCheckInTransaction(tx, scope, input, maxActive));
}

export async function createKoalaCheckInTransaction(
  tx: Tx,
  scope: KoalaCheckScope,
  input: {
    botId: string;
    situation: string;
    expectedRule: string;
    sourceMessageId: string | null;
    createdByName: string;
  },
  maxActive: number,
): Promise<KoalaCheckRow | "full"> {
  await lock(tx, `koala_checks:${input.botId}`);
  if ((await countActive(tx, scope, input.botId)) >= maxActive) return "full" as const;
  const id = randomUUID();
  const fields = koalaText(tx, "koala_checks", id, scope.spaceId);
  const [row] = await tx.$queryRaw<KoalaCheckRow[]>`INSERT INTO koala_checks AS c
      (id, "spaceId", "botId", situation, "expectedRule", "createdByUserId", "createdByName",
       "sourceMessageId")
      VALUES (${id}, ${scope.spaceId}, ${input.botId}, ${await fields.seal("situation", input.situation)},
        ${await fields.seal("expectedRule", input.expectedRule)}, ${scope.userId}, ${input.createdByName}, ${input.sourceMessageId})
      RETURNING ${CHECK_COLUMNS}`;
  return openCheck(tx, row!);
}

/** Null when the check is not in this space. A new text makes earlier results stop counting. */
export function updateKoalaCheck(
  db: Db,
  scope: KoalaCheckScope,
  checkId: string,
  patch: Parameters<typeof updateKoalaCheckInTransaction>[3],
) {
  return db.$transaction((tx) => updateKoalaCheckInTransaction(tx, scope, checkId, patch));
}

export async function updateKoalaCheckInTransaction(
  tx: Tx,
  scope: KoalaCheckScope,
  checkId: string,
  patch: { situation?: string; expectedRule?: string },
): Promise<KoalaCheckRow | null> {
  const [stored] = await tx.$queryRaw<KoalaCheckRow[]>`SELECT ${CHECK_COLUMNS}
      FROM koala_checks c WHERE c.id = ${checkId} AND c."spaceId" = ${scope.spaceId} FOR UPDATE`;
  if (!stored) return null;
  const current = await openCheck(tx, stored);
  const fields = koalaText(tx, "koala_checks", checkId, scope.spaceId);
  const situation = patch.situation ?? current.situation;
  const expectedRule = patch.expectedRule ?? current.expectedRule;
  const textChanged = situation !== current.situation || expectedRule !== current.expectedRule;
  const [row] = await tx.$queryRaw<KoalaCheckRow[]>`UPDATE koala_checks AS c SET
        situation = ${await fields.seal("situation", situation)}, "expectedRule" = ${await fields.seal("expectedRule", expectedRule)},
        revision = c.revision + ${textChanged ? 1 : 0}, "updatedAt" = CURRENT_TIMESTAMP
      WHERE c.id = ${checkId} AND c."spaceId" = ${scope.spaceId}
      RETURNING ${CHECK_COLUMNS}`;
  return row ? openCheck(tx, row) : null;
}

export async function removeKoalaCheck(
  db: Tx,
  scope: KoalaCheckScope,
  checkId: string,
): Promise<boolean> {
  const count = await db.$executeRaw`DELETE FROM koala_checks
    WHERE id = ${checkId} AND "spaceId" = ${scope.spaceId}`;
  return count > 0;
}

/**
 * Tries a person started in the last hour, in every space, including spaces they have left: the limit is per
 * person. A try that reached the model leaves usage rows under `koala-check:<result id>`, and
 * those stay when the check is deleted, so deleting and recreating checks never resets the count.
 */
async function recentTries(tx: Tx, userId: string, now: Date) {
  const since = new Date(now.getTime() - HOUR_MS);
  return runAsSystemInTransaction(tx, "count a person's check tries across spaces", async () => {
    const [row] = await tx.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM (
        SELECT r.id FROM koala_check_results r
        WHERE r."launchedByUserId" = ${userId} AND r."createdAt" > ${since}
        UNION
        SELECT substr(u."operationId", ${USAGE_PREFIX.length + 1}) FROM usage_records u
        WHERE u."userId" = ${userId} AND u."createdAt" > ${since}
          AND u."operationId" LIKE ${`${USAGE_PREFIX}%`}
      ) tries`;
    return row?.n ?? 0;
  });
}

export type KoalaCheckOpenRun =
  | { kind: "open"; result: KoalaCheckResultRow; started: boolean }
  | { kind: "limited"; remaining: number };

/** Starts one try, or returns the try already waiting or running for this check's text. */
export async function openKoalaCheckRun(
  db: Db,
  scope: KoalaCheckScope,
  input: {
    check: Pick<KoalaCheckRow, "id" | "botId" | "revision">;
    launcher: KoalaCheckPerson;
    model: KoalaCheckModelUsed;
    promptVersion: string;
    hourlyLimit: number;
    now: Date;
  },
): Promise<KoalaCheckOpenRun> {
  return db.$transaction(async (tx) => {
    const existing = async () => {
      const [row] = await tx.$queryRaw<KoalaCheckResultRow[]>`
        SELECT ${RESULT_COLUMNS(true)} FROM koala_check_results r
        WHERE r."checkId" = ${input.check.id} AND r."checkRevision" = ${input.check.revision}
          AND r."spaceId" = ${scope.spaceId} AND r.status IN ('queued', 'running')`;
      return row;
    };
    const open = await existing();
    if (open) return { kind: "open" as const, result: open, started: false };
    await lock(tx, `koala_check_user:${input.launcher.userId}`);
    const used = await recentTries(tx, input.launcher.userId, input.now);
    if (used >= input.hourlyLimit) return { kind: "limited" as const, remaining: 0 };
    const [row] = await tx.$queryRaw<KoalaCheckResultRow[]>`INSERT INTO koala_check_results AS r
      (id, "checkId", "spaceId", "botId", "checkRevision", "launchedByUserId", "launchedByName",
       status, "modelProvider", "modelId", "thinkingLevel", "promptVersion", "createdAt",
       "startedAt")
      VALUES (${randomUUID()}, ${input.check.id}, ${scope.spaceId}, ${input.check.botId},
        ${input.check.revision}, ${input.launcher.userId}, ${input.launcher.name}, 'running',
        ${input.model.provider}, ${input.model.id}, ${input.model.thinkingLevel},
        ${input.promptVersion}, ${input.now}, ${input.now})
      ON CONFLICT ("checkId", "checkRevision") WHERE status IN ('queued', 'running') DO NOTHING
      RETURNING ${RESULT_COLUMNS(true)}`;
    if (row) return { kind: "open" as const, result: row, started: true };
    const raced = await existing();
    if (!raced) throw new Error("Koala check try vanished while it was being opened");
    return { kind: "open" as const, result: raced, started: false };
  });
}

export type KoalaCheckSeriesStart =
  | { kind: "series"; seriesId: string | null; started: boolean }
  | { kind: "limited"; remaining: number; needed: number };

/**
 * Queues the given checks, in order, as one series. An agent has one open series at a time:
 * while one waits or runs, it is returned instead. Checks already being tried are skipped.
 */
export async function startKoalaCheckSeries(
  db: Db,
  scope: KoalaCheckScope,
  input: {
    botId: string;
    checkIds: readonly string[];
    launcher: KoalaCheckPerson;
    hourlyLimit: number;
    now: Date;
  },
): Promise<KoalaCheckSeriesStart> {
  return db.$transaction(async (tx) => {
    await lock(tx, `koala_checks:${input.botId}`);
    const [open] = await tx.$queryRaw<Array<{ seriesId: string }>>`SELECT "seriesId"
      FROM koala_check_results WHERE "spaceId" = ${scope.spaceId} AND "botId" = ${input.botId}
        AND "seriesId" IS NOT NULL AND status IN ('queued', 'running') LIMIT 1`;
    if (open) return { kind: "series" as const, seriesId: open.seriesId, started: false };
    if (!input.checkIds.length) return { kind: "series" as const, seriesId: null, started: false };
    const free = await tx.$queryRaw<Array<{ id: string; revision: number }>>`
      SELECT c.id, c.revision FROM koala_checks c
      WHERE c."spaceId" = ${scope.spaceId} AND c."botId" = ${input.botId} AND c.active
        AND c.id IN (${Sql.join([...input.checkIds])})
        AND NOT EXISTS (SELECT 1 FROM koala_check_results r WHERE r."checkId" = c.id
          AND r."checkRevision" = c.revision AND r.status IN ('queued', 'running'))`;
    const revisions = new Map(free.map((row) => [row.id, row.revision]));
    const queued = input.checkIds.filter((id) => revisions.has(id));
    if (!queued.length) return { kind: "series" as const, seriesId: null, started: false };
    await lock(tx, `koala_check_user:${input.launcher.userId}`);
    const remaining = Math.max(
      0,
      input.hourlyLimit - (await recentTries(tx, input.launcher.userId, input.now)),
    );
    if (remaining < queued.length)
      return { kind: "limited" as const, remaining, needed: queued.length };
    const seriesId = randomUUID();
    for (const [position, checkId] of queued.entries()) {
      await tx.$executeRaw`INSERT INTO koala_check_results
        (id, "checkId", "spaceId", "botId", "checkRevision", "launchedByUserId",
         "launchedByName", "seriesId", position, status, "createdAt")
        VALUES (${randomUUID()}, ${checkId}, ${scope.spaceId}, ${input.botId},
          ${revisions.get(checkId)!}, ${input.launcher.userId}, ${input.launcher.name},
          ${seriesId}, ${position}, 'queued', ${input.now})`;
    }
    return { kind: "series" as const, seriesId, started: true };
  });
}

/**
 * Moves the next waiting try of a series to running, with its check as it is now. A try whose
 * check changed, was switched off or was removed since it was queued is dropped.
 */
export async function claimNextKoalaCheckTry(
  db: Db,
  scope: KoalaCheckScope,
  seriesId: string,
  now: Date,
): Promise<{ result: KoalaCheckResultRow; check: KoalaCheckRow } | null> {
  for (;;) {
    const [claimed] = await db.$queryRaw<KoalaCheckResultRow[]>`
      UPDATE koala_check_results AS r SET status = 'running', "startedAt" = ${now}
      WHERE r.id = (SELECT q.id FROM koala_check_results q
        WHERE q."seriesId" = ${seriesId} AND q."spaceId" = ${scope.spaceId}
          AND q.status = 'queued'
        ORDER BY q.position LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING ${RESULT_COLUMNS(true)}`;
    if (!claimed) return null;
    const check = await findKoalaCheck(db, scope, claimed.checkId);
    if (check?.active && check.revision === claimed.checkRevision)
      return { result: claimed, check };
    await db.$executeRaw`DELETE FROM koala_check_results WHERE id = ${claimed.id}
      AND "spaceId" = ${scope.spaceId}`;
  }
}

export async function finishKoalaCheckTry(
  db: Db,
  scope: KoalaCheckScope,
  resultId: string,
  outcome: KoalaCheckFinish,
  now: Date,
): Promise<boolean> {
  const where = Sql.sql`WHERE id = ${resultId} AND "spaceId" = ${scope.spaceId} AND status = 'running'`;
  const model = outcome.model;
  const fields = koalaText(db, "koala_check_results", resultId, scope.spaceId);
  // A try that failed before its model was known keeps the fields it started with.
  const modelFields = model
    ? Sql.sql`, "modelProvider" = ${model.provider}, "modelId" = ${model.id},
        "thinkingLevel" = ${model.thinkingLevel}`
    : Sql.empty;
  const count = await db.$executeRaw`UPDATE koala_check_results SET status = 'done',
      verdict = ${outcome.verdict}, reason = ${await fields.seal("reason", outcome.reason)}, response = ${await fields.seal("response", outcome.response)},
      "promptVersion" = COALESCE(${outcome.promptVersion}, "promptVersion"),
      "finishedAt" = ${now} ${modelFields}
    ${where}`;
  return count > 0;
}

/** Drops the agent's waiting tries; the running one finishes. */
export async function stopKoalaCheckSeries(
  db: Db,
  scope: KoalaCheckScope,
  botId: string,
): Promise<number> {
  return db.$executeRaw`DELETE FROM koala_check_results
    WHERE "spaceId" = ${scope.spaceId} AND "botId" = ${botId} AND status = 'queued'`;
}

export async function koalaCheckSeries(
  db: Db,
  scope: KoalaCheckScope,
  botId: string,
): Promise<KoalaCheckSeriesRow | null> {
  const [row] = await db.$queryRaw<KoalaCheckSeriesRow[]>`
    WITH open AS (
      SELECT "seriesId" FROM koala_check_results
      WHERE "spaceId" = ${scope.spaceId} AND "botId" = ${botId} AND "seriesId" IS NOT NULL
        AND status IN ('queued', 'running')
      LIMIT 1
    )
    SELECT r."seriesId" AS id,
      (array_agg(r."launchedByUserId" ORDER BY r.position))[1] AS "startedByUserId",
      (array_agg(r."launchedByName" ORDER BY r.position))[1] AS "startedByName",
      count(*)::int AS total,
      (count(*) FILTER (WHERE r.status = 'done'))::int AS done,
      (array_agg(r."checkId") FILTER (WHERE r.status = 'running'))[1] AS "runningCheckId"
    FROM koala_check_results r JOIN open o ON o."seriesId" = r."seriesId"
    WHERE r."spaceId" = ${scope.spaceId}
    GROUP BY r."seriesId"`;
  return row ?? null;
}

/**
 * Settles tries a stopped process left behind: a try running longer than `staleMs` ends as an
 * error, and a series with no progress for as long loses its waiting tries.
 */
export async function settleStaleKoalaCheckTries(
  db: Db,
  scope: KoalaCheckScope,
  botId: string,
  input: { now: Date; staleMs: number; reason: string },
): Promise<void> {
  const before = new Date(input.now.getTime() - input.staleMs);
  // Waiting tries go first, while the abandoned running one still shows when it started: a
  // series with no recent progress is cleared in the same call that ends its running try.
  await db.$executeRaw`DELETE FROM koala_check_results q
    WHERE q."spaceId" = ${scope.spaceId} AND q."botId" = ${botId} AND q.status = 'queued'
      AND NOT EXISTS (SELECT 1 FROM koala_check_results s
        WHERE s."seriesId" = q."seriesId" AND s."spaceId" = ${scope.spaceId}
          AND ((s.status = 'running' AND s."startedAt" >= ${before})
            OR s."createdAt" >= ${before} OR s."finishedAt" >= ${before}))`;
  await finishAbandoned(
    db,
    before,
    input,
    Sql.sql`AND "spaceId"=${scope.spaceId} AND "botId"=${botId}`,
  );
}

async function finishAbandoned(
  db: Db,
  before: Date,
  input: { now: Date; reason: string },
  scope: Sql.Sql,
) {
  const where = Sql.sql`status='running' AND "startedAt"<${before} ${scope}`;
  const rows = await db.$queryRaw<
    Array<{ id: string; spaceId: string }>
  >`SELECT id,"spaceId" FROM koala_check_results WHERE ${where}`;
  let ended = 0;
  for (const row of rows) {
    const reason = await koalaText(db, "koala_check_results", row.id, row.spaceId).seal(
      "reason",
      input.reason,
    );
    ended +=
      await db.$executeRaw`UPDATE koala_check_results SET status='done',verdict='error',reason=${reason},"finishedAt"=${input.now} WHERE id=${row.id} AND ${where}`;
  }
  return ended;
}

/**
 * At service start, ends the tries another process left behind, in every space: a try running
 * longer than `staleMs` (a try lasts at most 90 seconds) and the waiting tries of a series with no
 * progress for as long. A live try of another process, as in a rolling restart, is left alone.
 */
export async function recoverInterruptedKoalaCheckTries(
  db: Db,
  input: { now: Date; staleMs: number; reason: string },
): Promise<{ ended: number; dropped: number }> {
  const before = new Date(input.now.getTime() - input.staleMs);
  return runAsSystem("end check tries a stopped process left behind", async () => {
    const dropped = await db.$executeRaw`DELETE FROM koala_check_results q
      WHERE q.status = 'queued'
        AND NOT EXISTS (SELECT 1 FROM koala_check_results s
          WHERE s."seriesId" = q."seriesId"
            AND ((s.status = 'running' AND s."startedAt" >= ${before})
              OR s."createdAt" >= ${before} OR s."finishedAt" >= ${before}))`;
    const ended = await finishAbandoned(db, before, input, Sql.empty);
    return { ended, dropped };
  });
}

/** How many active checks the agent has, and whether one is not respected: the panel's dot. */
export async function koalaCheckSummary(
  db: Db,
  scope: KoalaCheckScope,
  botId: string,
): Promise<{ total: number; failed: boolean }> {
  const [row] = await db.$queryRaw<Array<{ total: number; failed: boolean }>>`
    SELECT count(*)::int AS total, COALESCE(bool_or(v.verdict = 'failed'), false) AS failed
    FROM koala_checks c
    LEFT JOIN LATERAL (
      SELECT r.verdict FROM koala_check_results r
      WHERE r."checkId" = c.id AND r."checkRevision" = c.revision AND r.status = 'done'
        AND r.verdict IN ('passed', 'failed')
      ORDER BY r."createdAt" DESC, r.id DESC LIMIT 1
    ) v ON true
    WHERE c."spaceId" = ${scope.spaceId} AND c."botId" = ${botId} AND c.active`;
  return row ?? { total: 0, failed: false };
}
