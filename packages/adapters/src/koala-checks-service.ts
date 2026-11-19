import type { AgentRunModel, AgentRuntime, MemoryStore } from "@rakazo/adapter-kit";
import type {
  Actor,
  KoalaCheck,
  KoalaCheckFullOutcome,
  KoalaCheckList,
  KoalaCheckOutcome,
  KoalaCheckSeries,
} from "@rakazo/contracts";
import {
  KOALA_CHECK_LIMIT_REASON,
  KOALA_CHECK_MAX_ACTIVE_PER_AGENT,
  KOALA_CHECK_RUNS_PER_HOUR,
  KOALA_CHECK_TRIAL_TIMEOUT_MS,
} from "@rakazo/contracts";
import type { KoalaCheckResultRow, KoalaCheckRow, Prisma, PrismaClient } from "@rakazo/db";
import {
  claimNextKoalaCheckTry,
  createKoalaCheckInTransaction,
  findKoalaCheck,
  finishKoalaCheckTry,
  KOALA_CHECK_USAGE_PREFIX,
  koalaCheckOutcomes,
  koalaCheckSeries,
  koalaCheckSummary,
  listKoalaChecks,
  openKoalaCheckRun,
  recordUsage,
  recoverInterruptedKoalaCheckTries,
  removeKoalaCheck,
  runAsTenant,
  settleStaleKoalaCheckTries,
  startKoalaCheckSeries,
  stopKoalaCheckSeries,
  updateKoalaCheckInTransaction,
  withTransactionRetry,
} from "@rakazo/db";
import { syncKoalaCheckRule } from "./koala-check-rule.js";

export { koalaRuleFact } from "./koala-check-rule.js";

import { getLogger } from "@rakazo/logging";
import { koalaCheckSituation } from "./koala-check-situation.js";
import type { KoalaCheckBot } from "./koala-check-trial.js";
import {
  KOALA_CHECK_REASONS,
  koalaCheckInstructions,
  runKoalaCheckTrial,
} from "./koala-check-trial.js";
import { promptVersion } from "./runs/assembly/prompt-version.js";

/** Koala fork: the checks service behind the koalaChecks calls. Errors carry an RPC code. */
export class KoalaCheckError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "BAD_REQUEST" | "PRECONDITION_FAILED" | "TOO_MANY_REQUESTS",
    message: string,
    /** A reason the screen acts on, sent as the error's `data.reason`. */
    readonly reason?: typeof KOALA_CHECK_LIMIT_REASON,
  ) {
    super(message);
  }
}

export const KOALA_CHECK_MESSAGES = {
  notFound: "Controllo non trovato.",
  agentNotFound: "Agente non trovato.",
  messageNotFound: "Il messaggio di origine non è in questo spazio.",
  full: `Questo agente ha già ${KOALA_CHECK_MAX_ACTIVE_PER_AGENT} controlli: eliminane uno prima di aggiungerne altri.`,
  replyNotFound: "Risposta non trovata.",
  noModel:
    "Per provare i controlli serve un abbonamento a un modello collegato al tuo account. Collegalo nelle impostazioni dei modelli e riprova.",
  limit: (remaining: number, needed?: number) =>
    needed === undefined
      ? `Hai già fatto ${KOALA_CHECK_RUNS_PER_HOUR} prove nell'ultima ora. Riprova più tardi.`
      : `In quest'ora puoi fare ancora ${remaining} prove su ${KOALA_CHECK_RUNS_PER_HOUR}: ne servono ${needed}. Riprova più tardi o prova i controlli uno alla volta.`,
  interrupted: "Prova interrotta, riprova.",
} as const;

/** Past this a try is taken as abandoned by a stopped process: the trial limit plus margin. */
const STALE_AFTER_MS = KOALA_CHECK_TRIAL_TIMEOUT_MS + 60_000;

export type KoalaCheckModelResolver = (scope: {
  userId: string;
  spaceId: string;
  botId: string;
}) => Promise<AgentRunModel>;

export type KoalaChecksDeps = {
  prisma: PrismaClient;
  memory: MemoryStore;
  runtime: AgentRuntime;
  /** The model and effort the person would get with this agent in chat; throws when unusable. */
  resolveModel: KoalaCheckModelResolver;
  trialTimeoutMs?: number;
  /** Ends tries an earlier process left running; only the deployment's one service sets it. */
  recoverOnStart?: boolean;
  now?: () => Date;
};

type Person = { userId: string; name: string; timezone: string | null };

const iso = (value: Date | null) => (value ? value.toISOString() : null);

function outcome(row: KoalaCheckResultRow): KoalaCheckOutcome {
  return {
    id: row.id,
    checkId: row.checkId,
    status: row.status,
    verdict: row.verdict,
    reason: row.reason,
    launchedBy: { userId: row.launchedByUserId, name: row.launchedByName },
    modelProvider: row.modelProvider,
    modelId: row.modelId,
    thinkingLevel: row.thinkingLevel,
    promptVersion: row.promptVersion,
    seriesId: row.seriesId,
    createdAt: row.createdAt.toISOString(),
    startedAt: iso(row.startedAt),
    finishedAt: iso(row.finishedAt),
  };
}
const fullOutcome = (row: KoalaCheckResultRow): KoalaCheckFullOutcome => ({
  ...outcome(row),
  response: row.response,
});

function checkView(
  row: KoalaCheckRow,
  results: {
    latest?: KoalaCheckResultRow;
    lastVerdict?: KoalaCheckResultRow;
    open?: KoalaCheckResultRow;
  },
): KoalaCheck {
  return {
    id: row.id,
    botId: row.botId,
    situation: row.situation,
    expectedRule: row.expectedRule,
    sourceMessageId: row.sourceMessageId,
    createdBy: { userId: row.createdByUserId, name: row.createdByName },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    state: results.open ? (results.open.status === "queued" ? "queued" : "running") : "idle",
    latest: results.latest ? outcome(results.latest) : null,
    lastVerdict: results.lastVerdict ? outcome(results.lastVerdict) : null,
  };
}

/** Not respected first, then never tried, then respected; newest first inside each group. */
export function orderKoalaChecks(checks: readonly KoalaCheck[]): KoalaCheck[] {
  const rank = (check: KoalaCheck) =>
    check.lastVerdict?.verdict === "failed" ? 0 : check.lastVerdict ? 2 : 1;
  return [...checks].sort(
    (left, right) =>
      rank(left) - rank(right) ||
      right.createdAt.localeCompare(left.createdAt) ||
      right.id.localeCompare(left.id),
  );
}

export function createKoalaChecks(deps: KoalaChecksDeps) {
  const now = deps.now ?? (() => new Date());
  const timeoutMs = deps.trialTimeoutMs ?? KOALA_CHECK_TRIAL_TIMEOUT_MS;
  const pending = new Set<Promise<void>>();
  const db = deps.prisma;
  // Tries live in this process, so none from an earlier process can still be running. Every call
  // waits for this, so the first list after a restart already shows everything at rest.
  const ready = deps.recoverOnStart
    ? recoverInterruptedKoalaCheckTries(db, {
        now: now(),
        staleMs: STALE_AFTER_MS,
        reason: KOALA_CHECK_MESSAGES.interrupted,
      }).then(
        () => undefined,
        (error) => getLogger().error("koala check recovery failed", error),
      )
    : Promise.resolve();

  const changeCheck = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withTransactionRetry(() => db.$transaction(work, { isolationLevel: "Serializable" }));
  const mustFind = async (tx: Prisma.TransactionClient, actor: Actor, id: string) => {
    const check = await findKoalaCheck(tx, actor, id);
    if (!check) throw new KoalaCheckError("NOT_FOUND", KOALA_CHECK_MESSAGES.notFound);
    return check;
  };

  async function person(actor: Actor): Promise<Person> {
    const user = await db.user.findUnique({
      where: { id: actor.userId },
      select: { name: true, timezone: true },
    });
    return {
      userId: actor.userId,
      name: user?.name.trim() || "Persona",
      timezone: user?.timezone ?? null,
    };
  }

  async function agent(actor: Actor, botId: string): Promise<KoalaCheckBot> {
    const bot = await db.bot.findFirst({
      where: { id: botId, spaceId: actor.spaceId, archivedAt: null },
      select: { id: true, name: true, description: true, instructions: true },
    });
    if (!bot) throw new KoalaCheckError("NOT_FOUND", KOALA_CHECK_MESSAGES.agentNotFound);
    return bot;
  }

  async function ownedCheck(actor: Actor, checkId: string) {
    const check = await findKoalaCheck(db, actor, checkId);
    if (!check) throw new KoalaCheckError("NOT_FOUND", KOALA_CHECK_MESSAGES.notFound);
    return check;
  }

  async function settle(actor: Actor, botId: string) {
    await settleStaleKoalaCheckTries(db, actor, botId, {
      now: now(),
      staleMs: STALE_AFTER_MS,
      reason: KOALA_CHECK_MESSAGES.interrupted,
    });
  }

  async function views(actor: Actor, rows: KoalaCheckRow[]) {
    const results = await koalaCheckOutcomes(
      db,
      actor,
      rows.map((row) => row.id),
      false,
    );
    return rows.map((row) =>
      checkView(row, {
        latest: results.latest.get(row.id),
        lastVerdict: results.lastVerdict.get(row.id),
        open: results.open.get(row.id),
      }),
    );
  }

  async function series(actor: Actor, botId: string): Promise<KoalaCheckSeries | null> {
    const row = await koalaCheckSeries(db, actor, botId);
    return row
      ? {
          id: row.id,
          startedBy: { userId: row.startedByUserId, name: row.startedByName },
          total: row.total,
          done: row.done,
          runningCheckId: row.runningCheckId,
        }
      : null;
  }

  async function model(actor: Actor, botId: string) {
    try {
      return await deps.resolveModel({ userId: actor.userId, spaceId: actor.spaceId, botId });
    } catch (error) {
      getLogger().warn("koala check model unavailable", {
        reason: error instanceof Error ? error.message : String(error),
      });
      throw new KoalaCheckError("PRECONDITION_FAILED", KOALA_CHECK_MESSAGES.noModel);
    }
  }

  /** Tries one claimed result to the end. Never throws: every failure becomes an `error`. */
  async function attempt(
    actor: Actor,
    result: KoalaCheckResultRow,
    check: KoalaCheckRow,
    resolved?: AgentRunModel,
  ) {
    const signal = AbortSignal.timeout(timeoutMs);
    let used: AgentRunModel | undefined = resolved;
    try {
      const bot = await agent(actor, check.botId);
      const scope = { spaceId: actor.spaceId, userId: actor.userId };
      used ??= await deps.resolveModel({ ...scope, botId: check.botId });
      const context = {
        operationId: result.id,
        traceId: result.id,
        ...scope,
        botId: bot.id,
        signal,
      };
      const outcomeOf = await runKoalaCheckTrial({
        runtime: deps.runtime,
        model: used,
        bot,
        instructions: await koalaCheckInstructions(deps.memory, bot, context),
        situation: check.situation,
        expectedRule: check.expectedRule,
        scope,
        signal,
        onUsage: async (event) => {
          await recordUsage(db, event, {
            ...scope,
            botId: bot.id,
            operationId: `${KOALA_CHECK_USAGE_PREFIX}${result.id}`,
            operationKind: "setup",
          });
        },
      });
      await finishKoalaCheckTry(
        db,
        actor,
        result.id,
        {
          ...outcomeOf,
          model: {
            provider: used.provider,
            id: used.id,
            thinkingLevel: used.thinkingLevel ?? null,
          },
          promptVersion: promptVersion(),
        },
        now(),
      );
    } catch (error) {
      getLogger().warn("koala check try failed", {
        reason: error instanceof Error ? error.message : String(error),
      });
      await finishKoalaCheckTry(
        db,
        actor,
        result.id,
        {
          verdict: "error",
          reason: used
            ? signal.aborted
              ? KOALA_CHECK_REASONS.timeout
              : KOALA_CHECK_REASONS.model
            : KOALA_CHECK_MESSAGES.noModel,
          response: null,
          model: used
            ? { provider: used.provider, id: used.id, thinkingLevel: used.thinkingLevel ?? null }
            : null,
          promptVersion: null,
        },
        now(),
      ).catch((finishError) => getLogger().error("koala check finish failed", finishError));
    }
  }

  /** Detached from the request: closing the panel never stops a try. */
  function detach(actor: Actor, work: () => Promise<void>) {
    // Koala fork: a check's agent try is background work and sees no practice.
    const task = runAsTenant(
      { spaceId: actor.spaceId, userId: actor.userId, workPractices: [] },
      work,
    )
      .catch((error) => getLogger().error("koala check background work failed", error))
      .finally(() => pending.delete(task));
    pending.add(task);
  }

  async function runSeries(actor: Actor, seriesId: string) {
    for (;;) {
      const next = await claimNextKoalaCheckTry(db, actor, seriesId, now());
      if (!next) return;
      await attempt(actor, next.result, next.check);
    }
  }

  async function listView(actor: Actor, botId: string): Promise<KoalaCheckList> {
    await ready;
    await agent(actor, botId);
    await settle(actor, botId);
    const rows = await listKoalaChecks(db, actor, botId, KOALA_CHECK_MAX_ACTIVE_PER_AGENT);
    return {
      checks: orderKoalaChecks(await views(actor, rows)),
      series: await series(actor, botId),
      maxActive: KOALA_CHECK_MAX_ACTIVE_PER_AGENT,
    };
  }

  async function oneView(actor: Actor, check: KoalaCheckRow) {
    const [view] = await views(actor, [check]);
    return view!;
  }

  return {
    list: listView,

    async summary(actor: Actor, botId: string) {
      await ready;
      await agent(actor, botId);
      return koalaCheckSummary(db, actor, botId);
    },

    /** The agent and, only when it is certain, the person's request a reply answered. */
    async draft(actor: Actor, messageId: string) {
      await ready;
      const reply = await db.message.findFirst({
        where: { id: messageId, thread: { spaceId: actor.spaceId } },
        select: { role: true, botId: true, runId: true, replyToMessageId: true },
      });
      if (reply?.role !== "bot" || !reply.botId)
        throw new KoalaCheckError("NOT_FOUND", KOALA_CHECK_MESSAGES.replyNotFound);
      await agent(actor, reply.botId);
      const message = { role: true, authorUserId: true, blocks: true } as const;
      const quoted = reply.replyToMessageId
        ? await db.message.findFirst({
            where: { id: reply.replyToMessageId, thread: { spaceId: actor.spaceId } },
            select: message,
          })
        : null;
      const run =
        !reply.replyToMessageId && reply.runId
          ? await db.run.findFirst({
              where: { id: reply.runId, spaceId: actor.spaceId },
              select: { userId: true, sourceMessage: { select: message } },
            })
          : null;
      return {
        botId: reply.botId,
        situation: koalaCheckSituation({
          quoted: reply.replyToMessageId ? (quoted ?? null) : undefined,
          run: run ? { userId: run.userId, source: run.sourceMessage } : null,
        }),
      };
    },

    async create(
      actor: Actor,
      input: { botId: string; situation: string; expectedRule: string; sourceMessageId?: string },
    ) {
      await ready;
      const bot = await agent(actor, input.botId);
      if (input.sourceMessageId) {
        const message = await db.message.findFirst({
          where: { id: input.sourceMessageId, thread: { spaceId: actor.spaceId } },
          select: { id: true },
        });
        if (!message)
          throw new KoalaCheckError("BAD_REQUEST", KOALA_CHECK_MESSAGES.messageNotFound);
      }
      const author = await person(actor);
      const { row, ruleSaved } = await changeCheck(async (tx) => {
        const created = await createKoalaCheckInTransaction(
          tx,
          actor,
          {
            botId: bot.id,
            situation: input.situation,
            expectedRule: input.expectedRule,
            sourceMessageId: input.sourceMessageId ?? null,
            createdByName: author.name,
          },
          KOALA_CHECK_MAX_ACTIVE_PER_AGENT,
        );
        if (created === "full")
          throw new KoalaCheckError(
            "BAD_REQUEST",
            KOALA_CHECK_MESSAGES.full,
            KOALA_CHECK_LIMIT_REASON,
          );
        const ruleSaved = await syncKoalaCheckRule(tx, actor, created, {
          create: true,
          timezone: author.timezone,
        });
        return { row: created, ruleSaved };
      });
      return { check: await oneView(actor, row), ruleSaved };
    },

    async update(
      actor: Actor,
      input: { checkId: string; situation?: string; expectedRule?: string },
    ) {
      await ready;
      const { checkId, ...patch } = input;
      const row = await changeCheck(async (tx) => {
        const old = await mustFind(tx, actor, checkId);
        const updated = await updateKoalaCheckInTransaction(tx, actor, checkId, patch);
        if (!updated) throw new KoalaCheckError("NOT_FOUND", KOALA_CHECK_MESSAGES.notFound);
        if (old.expectedRule !== updated.expectedRule)
          await syncKoalaCheckRule(tx, actor, old, { next: updated.expectedRule });
        return updated;
      });
      return { check: await oneView(actor, row) };
    },

    async remove(actor: Actor, checkId: string) {
      await ready;
      await changeCheck(async (tx) => {
        const old = await mustFind(tx, actor, checkId);
        await syncKoalaCheckRule(tx, actor, old, { next: null });
        await removeKoalaCheck(tx, actor, checkId);
      });
      return { ok: true as const };
    },

    async run(actor: Actor, checkId: string) {
      await ready;
      const check = await ownedCheck(actor, checkId);
      await agent(actor, check.botId);
      await settle(actor, check.botId);
      const resolved = await model(actor, check.botId);
      const launcher = await person(actor);
      const opened = await openKoalaCheckRun(db, actor, {
        check,
        launcher,
        model: {
          provider: resolved.provider,
          id: resolved.id,
          thinkingLevel: resolved.thinkingLevel ?? null,
        },
        promptVersion: promptVersion(),
        hourlyLimit: KOALA_CHECK_RUNS_PER_HOUR,
        now: now(),
      });
      if (opened.kind === "limited")
        throw new KoalaCheckError("TOO_MANY_REQUESTS", KOALA_CHECK_MESSAGES.limit(0));
      if (opened.started) detach(actor, () => attempt(actor, opened.result, check, resolved));
      return { result: fullOutcome(opened.result), started: opened.started };
    },

    async runAll(actor: Actor, botId: string) {
      await ready;
      await agent(actor, botId);
      await settle(actor, botId);
      const current = await series(actor, botId);
      if (current) return { series: current, started: false };
      // Fails before anything is queued when this person has no usable model.
      await model(actor, botId);
      // Tried from the top of the list the person sees.
      const ordered = (await listView(actor, botId)).checks
        .filter((check) => check.state === "idle")
        .map((check) => check.id);
      const started = await startKoalaCheckSeries(db, actor, {
        botId,
        checkIds: ordered,
        launcher: await person(actor),
        hourlyLimit: KOALA_CHECK_RUNS_PER_HOUR,
        now: now(),
      });
      if (started.kind === "limited")
        throw new KoalaCheckError(
          "TOO_MANY_REQUESTS",
          KOALA_CHECK_MESSAGES.limit(started.remaining, started.needed),
        );
      if (started.started && started.seriesId) {
        const seriesId = started.seriesId;
        detach(actor, () => runSeries(actor, seriesId));
      }
      return { series: await series(actor, botId), started: started.started };
    },

    async stopAll(actor: Actor, botId: string) {
      await ready;
      await agent(actor, botId);
      return { dropped: await stopKoalaCheckSeries(db, actor, botId) };
    },

    async result(actor: Actor, checkId: string) {
      await ready;
      const check = await ownedCheck(actor, checkId);
      await settle(actor, check.botId);
      const results = await koalaCheckOutcomes(db, actor, [check.id], true);
      const latest = results.latest.get(check.id);
      const lastVerdict = results.lastVerdict.get(check.id);
      return {
        check: checkView(check, { latest, lastVerdict, open: results.open.get(check.id) }),
        latest: latest ? fullOutcome(latest) : null,
        lastVerdict: lastVerdict ? fullOutcome(lastVerdict) : null,
      };
    },

    /** Resolves once every try started by this instance has finished; for tests and shutdown. */
    async settled() {
      while (pending.size) await Promise.allSettled([...pending]);
    },
  };
}

export type KoalaChecks = ReturnType<typeof createKoalaChecks>;
