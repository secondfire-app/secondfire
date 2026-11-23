import { randomUUID } from "node:crypto";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";
import { koalaCompanyRole } from "./koala-access.js";

/**
 * Koala fork, custode della memoria: its switch, its register and the review requests it files.
 * The database decides who reads and writes each row; these functions only shape the queries.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type KoalaKeeperScope = { spaceId: string; userId: string };

export const KOALA_KEEPER_REQUEST_KINDS = ["contradiction", "stale", "orphan", "rule"] as const;
export type KoalaKeeperRequestKind = (typeof KOALA_KEEPER_REQUEST_KINDS)[number];
export type KoalaKeeperRequestStatus = "open" | "done" | "kept" | "confirmed";
/** `preview` reads and counts, never writes; `cap` cleans the documents that went past their cap. */
export type KoalaKeeperRunKind = "nightly" | "weekly" | "preview" | "cap";
export type KoalaKeeperRunExit = "goal" | "budget" | "no_progress";

const MANAGERS = new Set(["owner", "companyAdmin"]);

export async function koalaKeeperMayManage(db: Db, scope: KoalaKeeperScope) {
  return MANAGERS.has((await koalaCompanyRole(db, scope)) ?? "");
}

export type KoalaKeeperSettings = {
  enabled: boolean;
  /**
   * Memoria pulita: the keeper also removes duplicates and superseded entries from the notes and
   * deletes identical copies of sheets. Off until a person turns it on, also where the keeper
   * was on before.
   */
  cleaning: boolean;
  actorUserId: string | null;
  updatedAt: Date | null;
};

export async function getKoalaKeeperSettings(
  db: Db,
  scope: KoalaKeeperScope,
): Promise<KoalaKeeperSettings> {
  const [row] = await db.$queryRaw<
    Array<{ enabled: boolean; cleaning: boolean; actorUserId: string | null; updatedAt: Date }>
  >`SELECT enabled, cleaning, "actorUserId", "updatedAt" FROM koala_memory_keeper_settings
    WHERE "spaceId" = ${scope.spaceId}`;
  return row ?? { enabled: false, cleaning: false, actorUserId: null, updatedAt: null };
}

/** Only the owner and the company administrators turn it on or off, by their own request. */
export async function setKoalaKeeperEnabled(db: Db, scope: KoalaKeeperScope, enabled: boolean) {
  if (!(await koalaKeeperMayManage(db, scope)))
    throw new ClientError(
      "FORBIDDEN",
      "Solo il proprietario e gli amministratori possono accendere o spegnere il custode.",
    );
  await db.$executeRaw`INSERT INTO koala_memory_keeper_settings
      ("spaceId", enabled, "actorUserId", "updatedByUserId", "updatedAt")
    VALUES (${scope.spaceId}, ${enabled}, ${enabled ? scope.userId : null}, ${scope.userId}, now())
    ON CONFLICT ("spaceId") DO UPDATE SET enabled = EXCLUDED.enabled,
      "actorUserId" = CASE WHEN EXCLUDED.enabled THEN EXCLUDED."actorUserId"
        ELSE koala_memory_keeper_settings."actorUserId" END,
      "updatedByUserId" = EXCLUDED."updatedByUserId", "updatedAt" = now()`;
  return getKoalaKeeperSettings(db, scope);
}

/**
 * The cleaning's own switch. Only the owner and the company administrators, by their own request;
 * it works where the keeper is on, with the identity of who turned the keeper on.
 */
export async function setKoalaKeeperCleaning(db: Db, scope: KoalaKeeperScope, cleaning: boolean) {
  if (!(await koalaKeeperMayManage(db, scope)))
    throw new ClientError(
      "FORBIDDEN",
      "Solo il proprietario e gli amministratori possono accendere o spegnere la pulizia.",
    );
  await db.$executeRaw`INSERT INTO koala_memory_keeper_settings
      ("spaceId", enabled, cleaning, "updatedByUserId", "updatedAt")
    VALUES (${scope.spaceId}, false, ${cleaning}, ${scope.userId}, now())
    ON CONFLICT ("spaceId") DO UPDATE SET cleaning = EXCLUDED.cleaning,
      "updatedByUserId" = EXCLUDED."updatedByUserId", "updatedAt" = now()`;
  return getKoalaKeeperSettings(db, scope);
}

/** The spaces where the keeper is on, for the scheduler. */
export function listKoalaKeeperSpaces(db: Db) {
  return runAsSystem(
    "custode della memoria: spazi accesi",
    () => db.$queryRaw<Array<{ spaceId: string; actorUserId: string | null }>>`
      SELECT "spaceId", "actorUserId" FROM koala_memory_keeper_settings WHERE enabled
      ORDER BY "spaceId"`,
  );
}

/**
 * One nightly and one weekly run per space and day: a second instance finds it taken and stops.
 * A run for documents past their cap is not tied to the day.
 */
export function claimKoalaKeeperRun(
  db: Db,
  input: { spaceId: string; actorUserId: string | null; kind: KoalaKeeperRunKind; runDate: string },
) {
  return runAsSystem("custode della memoria: prenota il giro", async () => {
    const id = randomUUID();
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      INSERT INTO koala_memory_keeper_runs (id, "spaceId", "actorUserId", kind, "runDate")
      VALUES (${id}, ${input.spaceId}, ${input.actorUserId}, ${input.kind}, ${input.runDate}::date)
      ON CONFLICT ("spaceId", kind, "runDate") WHERE kind IN ('nightly', 'weekly')
      DO NOTHING RETURNING id`;
    return rows[0]?.id ?? null;
  });
}

/** When the last run of the space started: the nightly run reads what changed since then. */
export async function lastKoalaKeeperRunStart(db: Db, spaceId: string, before: string) {
  const [row] = await runAsSystem(
    "custode della memoria: ultimo giro",
    () => db.$queryRaw<Array<{ startedAt: Date }>>`
      SELECT "startedAt" FROM koala_memory_keeper_runs
      WHERE "spaceId" = ${spaceId} AND id <> ${before} AND status = 'finished'
        AND kind IN ('nightly', 'weekly')
      ORDER BY "startedAt" DESC LIMIT 1`,
  );
  return row?.startedAt ?? null;
}

export type KoalaKeeperRegisterFix = {
  kind: string;
  path: string;
  target?: string;
  botId?: string;
};
export type KoalaKeeperRunResult = {
  status: "finished" | "failed" | "stopped";
  exit: KoalaKeeperRunExit | null;
  reason: string | null;
  rounds: number;
  modelCalls: number;
  model: { provider: string; id: string } | null;
  looked: unknown[];
  fixed: KoalaKeeperRegisterFix[];
  asked: unknown[];
  broken: unknown[];
  /** A preview's counts for each agent. */
  preview?: unknown[];
};

/** The register entry: what it looked at, fixed and asked, and the Gateway's rows. */
export function finishKoalaKeeperRun(db: Db, runId: string, result: KoalaKeeperRunResult) {
  return runAsSystem("custode della memoria: registro del giro", async () => {
    const [run] = await db.$queryRaw<
      Array<{ spaceId: string; actorUserId: string | null; startedAt: Date }>
    >`SELECT "spaceId", "actorUserId", "startedAt" FROM koala_memory_keeper_runs WHERE id = ${runId}`;
    if (!run) return;
    // Every model call of the run left its own row in the Gateway's register first.
    const decisions = run.actorUserId
      ? await db.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM koala_model_decisions
          WHERE "spaceId" = ${run.spaceId} AND "userId" = ${run.actorUserId}
            AND purpose = 'custode della memoria' AND "createdAt" >= ${run.startedAt}
          ORDER BY "createdAt", id`
      : [];
    await db.$executeRaw`UPDATE koala_memory_keeper_runs SET status = ${result.status},
        "exit" = ${result.exit}, reason = ${result.reason?.slice(0, 500) ?? null},
        rounds = ${result.rounds}, "modelCalls" = ${result.modelCalls},
        "modelProvider" = ${result.model?.provider ?? null}, "modelId" = ${result.model?.id ?? null},
        looked = ${JSON.stringify(result.looked)}::jsonb, fixed = ${JSON.stringify(result.fixed)}::jsonb,
        asked = ${JSON.stringify(result.asked)}::jsonb, broken = ${JSON.stringify(result.broken)}::jsonb,
        "gatewayDecisions" = ${JSON.stringify(decisions.map((row) => row.id))}::jsonb,
        preview = ${result.preview ? JSON.stringify(result.preview) : null}::jsonb,
        "finishedAt" = now()
      WHERE id = ${runId}`;
  });
}

/** Mistakes the keeper fixed after each agent, in the runs of the last days, by kind. */
export async function koalaKeeperPastFixes(db: Db, spaceId: string, sinceDays: number) {
  const rows = await runAsSystem(
    "custode della memoria: errori passati",
    () => db.$queryRaw<Array<{ fixed: KoalaKeeperRegisterFix[] }>>`
      SELECT fixed FROM koala_memory_keeper_runs
      WHERE "spaceId" = ${spaceId} AND "startedAt" > now() - make_interval(days => ${sinceDays})
        AND status = 'finished' AND kind <> 'preview'`,
  );
  return rows.flatMap((row) => (Array.isArray(row.fixed) ? row.fixed : []));
}

export type KoalaKeeperRunView = {
  id: string;
  kind: KoalaKeeperRunKind;
  runDate: string;
  status: string;
  exit: KoalaKeeperRunExit | null;
  reason: string | null;
  rounds: number;
  modelCalls: number;
  modelProvider: string | null;
  modelId: string | null;
  looked: unknown[];
  fixed: unknown[];
  asked: unknown[];
  broken: unknown[];
  gatewayDecisions: string[];
  preview?: unknown[] | null;
  startedAt: Date;
  finishedAt: Date | null;
};

/** The register, newest first. The database shows it only to the owner and administrators. */
export function listKoalaKeeperRuns(db: Db, scope: KoalaKeeperScope, limit = 5) {
  return db.$queryRaw<KoalaKeeperRunView[]>`
    SELECT id, kind, to_char("runDate", 'YYYY-MM-DD') AS "runDate", status, "exit", reason, rounds,
      "modelCalls", "modelProvider", "modelId", looked, fixed, asked, broken, "gatewayDecisions",
      "startedAt", "finishedAt"
    FROM koala_memory_keeper_runs WHERE "spaceId" = ${scope.spaceId} AND kind <> 'preview'
    ORDER BY "startedAt" DESC, id DESC LIMIT ${Math.max(1, Math.min(limit, 20))}`;
}

/**
 * Asks for a read-only preview of the cleaning, as this person. The service runs it; while one
 * waits or runs in the space a second request returns null.
 */
export function requestKoalaKeeperPreview(db: Db, scope: KoalaKeeperScope, maxModelCalls?: number) {
  return runAsSystem("custode della memoria: richiesta di anteprima", async () => {
    const id = randomUUID();
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      INSERT INTO koala_memory_keeper_runs (id, "spaceId", "actorUserId", kind, "runDate", status,
        "maxModelCalls")
      VALUES (${id}, ${scope.spaceId}, ${scope.userId}, 'preview', CURRENT_DATE, 'requested',
        ${maxModelCalls ?? null})
      ON CONFLICT ("spaceId") WHERE kind = 'preview' AND status IN ('requested', 'running')
      DO NOTHING RETURNING id`;
    return rows[0]?.id ?? null;
  });
}

/** Takes the previews that wait: each is handed to one instance only. */
export function claimKoalaKeeperPreviews(db: Db) {
  return runAsSystem(
    "custode della memoria: anteprime in attesa",
    () => db.$queryRaw<
      Array<{
        id: string;
        spaceId: string;
        actorUserId: string | null;
        maxModelCalls: number | null;
      }>
    >`UPDATE koala_memory_keeper_runs SET status = 'running', "startedAt" = now()
      WHERE kind = 'preview' AND status = 'requested'
      RETURNING id, "spaceId", "actorUserId", "maxModelCalls"`,
  );
}

/** The last preview of the space; the database shows it only to the owner and administrators. */
export async function lastKoalaKeeperPreview(db: Db, scope: KoalaKeeperScope) {
  const [row] = await db.$queryRaw<KoalaKeeperRunView[]>`
    SELECT id, kind, to_char("runDate", 'YYYY-MM-DD') AS "runDate", status, "exit", reason, rounds,
      "modelCalls", "modelProvider", "modelId", looked, fixed, asked, broken, "gatewayDecisions",
      preview, "startedAt", "finishedAt"
    FROM koala_memory_keeper_runs WHERE "spaceId" = ${scope.spaceId} AND kind = 'preview'
    ORDER BY "startedAt" DESC, id DESC LIMIT 1`;
  return row ?? null;
}

/** The agent that last wrote each sheet, from the memory receipts; null when a person did. */
export async function koalaKeeperSheetAuthors(db: Db, spaceId: string, paths: readonly string[]) {
  if (!paths.length) return new Map<string, string>();
  const rows = await db.$queryRaw<Array<{ path: string; botId: string | null }>>`
    SELECT DISTINCT ON (lower(path)) lower(path) AS path, "botId" FROM koala_memory_receipts
    WHERE "spaceId" = ${spaceId} AND lower(path) = ANY(${paths.map((path) => path.toLowerCase())})
    ORDER BY lower(path), "createdAt" DESC, id DESC`;
  return new Map(rows.flatMap((row) => (row.botId ? [[row.path, row.botId] as const] : [])));
}

export type KoalaKeeperRequestInput = {
  keeperRunId: string | null;
  kind: KoalaKeeperRequestKind;
  fingerprint: string;
  first: { path: string; revision: string | null; quote: string | null };
  second: { path: string; revision: string | null; quote: string | null } | null;
  question: string;
  rule?: { botId: string; kind: string; situation: string; rule: string };
  /** A question about a memory document: only who may read the document sees it. */
  documentId?: string;
};

/** Files one question for a person; the same open question is never filed twice. */
export async function fileKoalaKeeperRequest(
  db: Db,
  scope: KoalaKeeperScope,
  input: KoalaKeeperRequestInput,
): Promise<string | null> {
  const id = randomUUID();
  const fields = koalaText(db, "koala_memory_keeper_requests", id, scope.spaceId);
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    INSERT INTO koala_memory_keeper_requests (id, "spaceId", "keeperRunId", kind, fingerprint,
      "firstPath", "firstRevision", "firstQuote", "secondPath", "secondRevision", "secondQuote",
      question, "botId", "ruleKind", situation, "proposedRule", "createdByUserId", "documentId")
    VALUES (${id}, ${scope.spaceId}, ${input.keeperRunId}, ${input.kind}, ${input.fingerprint},
      ${input.first.path}, ${input.first.revision}, ${await fields.seal("firstQuote", input.first.quote)},
      ${input.second?.path ?? null}, ${input.second?.revision ?? null},
      ${await fields.seal("secondQuote", input.second?.quote ?? null)},
      ${await fields.seal("question", input.question)}, ${input.rule?.botId ?? null},
      ${input.rule?.kind ?? null}, ${await fields.seal("situation", input.rule?.situation ?? null)},
      ${await fields.seal("proposedRule", input.rule?.rule ?? null)}, ${scope.userId},
      ${input.documentId ?? null})
    ON CONFLICT ("spaceId", fingerprint) WHERE status = 'open' DO NOTHING RETURNING id`;
  return rows[0]?.id ?? null;
}

export type KoalaKeeperRequestView = {
  id: string;
  kind: KoalaKeeperRequestKind;
  status: KoalaKeeperRequestStatus;
  first: { path: string; revision: string | null; quote: string | null };
  second: { path: string; revision: string | null; quote: string | null } | null;
  question: string;
  botId: string | null;
  situation: string | null;
  proposedRule: string | null;
  checkId: string | null;
  /** Set when the two passages are entries of one memory document. */
  documentId: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
};

type RequestRow = {
  id: string;
  spaceId: string;
  kind: KoalaKeeperRequestKind;
  status: KoalaKeeperRequestStatus;
  firstPath: string;
  firstRevision: string | null;
  firstQuote: string | null;
  secondPath: string | null;
  secondRevision: string | null;
  secondQuote: string | null;
  question: string;
  botId: string | null;
  situation: string | null;
  proposedRule: string | null;
  checkId: string | null;
  documentId: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
};

async function requestView(db: Db, row: RequestRow): Promise<KoalaKeeperRequestView> {
  const fields = koalaText(db, "koala_memory_keeper_requests", row.id, row.spaceId);
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    first: {
      path: row.firstPath,
      revision: row.firstRevision,
      quote: await fields.open("firstQuote", row.firstQuote),
    },
    second: row.secondPath
      ? {
          path: row.secondPath,
          revision: row.secondRevision,
          quote: await fields.open("secondQuote", row.secondQuote),
        }
      : null,
    question: await fields.open("question", row.question),
    botId: row.botId,
    situation: await fields.open("situation", row.situation),
    proposedRule: await fields.open("proposedRule", row.proposedRule),
    checkId: row.checkId,
    documentId: row.documentId,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
  };
}

export async function listKoalaKeeperRequests(db: Db, scope: KoalaKeeperScope) {
  const rows = await db.$queryRaw<RequestRow[]>`
    SELECT id, "spaceId", kind, status, "firstPath", "firstRevision", "firstQuote", "secondPath",
      "secondRevision", "secondQuote", question, "botId", situation, "proposedRule", "checkId",
      "documentId", "createdAt", "resolvedAt"
    FROM koala_memory_keeper_requests
    WHERE "spaceId" = ${scope.spaceId} AND status = 'open'
    ORDER BY "createdAt" DESC, id DESC LIMIT 200`;
  return Promise.all(rows.map((row) => requestView(db, row)));
}

export async function countOpenKoalaKeeperRequests(db: Db, scope: KoalaKeeperScope) {
  const [row] = await db.$queryRaw<Array<{ open: number }>>`
    SELECT count(*)::int AS open FROM koala_memory_keeper_requests
    WHERE "spaceId" = ${scope.spaceId} AND status = 'open'`;
  return row?.open ?? 0;
}

export async function getKoalaKeeperRequest(db: Db, scope: KoalaKeeperScope, id: string) {
  const [row] = await db.$queryRaw<RequestRow[]>`
    SELECT id, "spaceId", kind, status, "firstPath", "firstRevision", "firstQuote", "secondPath",
      "secondRevision", "secondQuote", question, "botId", situation, "proposedRule", "checkId",
      "documentId", "createdAt", "resolvedAt"
    FROM koala_memory_keeper_requests WHERE "spaceId" = ${scope.spaceId} AND id = ${id}`;
  if (!row) throw new ClientError("NOT_FOUND", "Richiesta di revisione non trovata.");
  return requestView(db, row);
}

/** A person answers once: done, kept as it is, or (for a proposed rule) confirmed. */
export async function resolveKoalaKeeperRequest(
  db: Db,
  scope: KoalaKeeperScope,
  input: { id: string; status: Exclude<KoalaKeeperRequestStatus, "open">; checkId?: string },
) {
  const changed = await db.$executeRaw`UPDATE koala_memory_keeper_requests
    SET status = ${input.status}, "checkId" = ${input.checkId ?? null},
      "resolvedByUserId" = ${scope.userId}, "resolvedAt" = now()
    WHERE "spaceId" = ${scope.spaceId} AND id = ${input.id} AND status = 'open'`;
  if (!changed)
    throw new ClientError("CONFLICT", "Questa richiesta è già stata chiusa o non esiste.");
}
