import type { ConnectorTool } from "@rakazo/adapter-kit";
import {
  isKoalaJohnnyTool,
  KOALA_JOHNNY_HANDOFF_TOOL,
  KoalaJohnnyHandoffInputSchema,
} from "@rakazo/contracts";
import {
  KoalaJohnnyLimitError,
  koalaJohnnyComputers,
  koalaJohnnyMayUse,
  koalaJohnnyModelDecisions,
  koalaJohnnyPassCase,
  koalaJohnnyQueue,
  koalaJohnnyRead,
  koalaJohnnyTurnErrors,
} from "@rakazo/db";
import { koalaRecentLogLines } from "@rakazo/logging";
import { z } from "zod";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";
import { refusal } from "./runs/turn/tool-refusal.js";

/**
 * Koala fork, Johnny (20/11/2026): the tools of the company's support agent. Five read the state
 * of the company in one read-only transaction each (koalaJohnnyRead), limited by the database to
 * the company of the turn and to its owner and administrators. The sixth passes a case to the
 * direction of the project, once per message of a person, a few per hour.
 */
const runIdArg = {
  type: "string",
  maxLength: 64,
  description: "Id of the turn to look at, as johnny_turn_errors returns it.",
} as const;

export const koalaJohnnyToolDefinitions: ConnectorTool[] = [
  {
    name: "johnny_turn_errors",
    description:
      "Read the latest failed turns of this company: turn id, agent, status, time and the error text. Pass run_id for one turn, or chat_id for the turns of one chat. Read only.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        run_id: runIdArg,
        chat_id: {
          type: "string",
          maxLength: 64,
          description: "Id of a chat (thread) of this company, to see only its turns.",
        },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
  },
  {
    name: "johnny_gateway_decisions",
    description:
      "Read the decisions of the model gateway of this company: purpose, data class, where it was allowed to go, outcome and reason. No content and no provider or model names. Pass run_id for the decisions around one turn. Read only.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: { run_id: runIdArg, limit: { type: "integer", minimum: 1, maximum: 30 } },
    },
  },
  {
    name: "johnny_computers",
    description:
      "Read the state of the computers of the agents of this company: running or stopped, since when, disk use. Read only.",
    readOnly: true,
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "johnny_service_health",
    description:
      "Check the health of the services this company uses: database, work queue, agent computers, web service and worker. Read only.",
    readOnly: true,
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "johnny_turn_log",
    description:
      "Read the server's recent warning and error lines of this company, for one turn when run_id is given. Only lines since the last restart of the worker are kept. Read only.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: { run_id: runIdArg, limit: { type: "integer", minimum: 1, maximum: 60 } },
    },
  },
  {
    name: KOALA_JOHNNY_HANDOFF_TOOL,
    description:
      "Pass this case to the direction of the project, who can change the code or act on the server. Use it only when the person explicitly asks you to pass it on, once per request. Write what happened in summary (one or two sentences, no customer content), what you already checked, and the turn id, time and error as evidence. Then tell the person: «Ho passato il caso alla regia».",
    inputSchema: z.toJSONSchema(KoalaJohnnyHandoffInputSchema, { io: "input" }),
  },
];

/** Offered only to Johnny, only in a turn a person started, and only to owner or administrators. */
export async function koalaJohnnyToolsAllowed(
  prisma: Parameters<typeof koalaJohnnyMayUse>[0],
  run: { trigger: string },
  botId: string,
): Promise<boolean> {
  if (run.trigger !== "user") return false;
  return koalaJohnnyMayUse(prisma, botId).catch(() => false);
}

/** Called again at dispatch: a lost role or an agent that stopped being Johnny refuses at once. */
export async function koalaJohnnyToolRefusal(ctx: RunContext, name: string) {
  if (!isKoalaJohnnyTool(name)) return null;
  if (await koalaJohnnyToolsAllowed(ctx.deps.prisma, ctx.run, ctx.bot.id)) return null;
  return refusal(
    "koala_johnny_only",
    "Only Johnny, in a turn of the owner or of an administrator, can use this tool.",
  );
}

const limitArg = (value: unknown, max: number, fallback: number) => {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(Math.max(number, 1), max);
};
const idArg = (value: unknown) =>
  typeof value === "string" && value.trim() && value.trim().length <= 64 ? value.trim() : undefined;

function iso(value: Date | null | undefined) {
  return value ? new Date(value).toISOString() : null;
}

const API_READY_TIMEOUT_MS = 1_500;
const DEFAULT_API_READY_URL = "http://api:3100/ready";

async function apiReadiness(env: NodeJS.ProcessEnv = process.env) {
  const configured = env.KOALA_JOHNNY_API_READY_URL?.trim();
  if (configured === "off") return "not_checked";
  try {
    const response = await fetch(configured || DEFAULT_API_READY_URL, {
      signal: AbortSignal.timeout(API_READY_TIMEOUT_MS),
      redirect: "error",
    });
    return response.ok ? "ok" : `degraded (HTTP ${response.status})`;
  } catch {
    return "unreachable from the worker";
  }
}

export const koalaJohnnyTools: ToolHandlers = {
  async johnny_turn_errors(ctx, call) {
    const turns = await koalaJohnnyRead(ctx.deps.prisma, (tx) =>
      koalaJohnnyTurnErrors(tx, {
        max: limitArg(call.args.limit, 20, 10),
        runId: idArg(call.args.run_id),
        threadId: idArg(call.args.chat_id),
      }),
    );
    return call.finish({
      turns: turns.map((turn) => ({
        runId: turn.runId,
        agent: turn.agentName,
        agentId: turn.botId,
        chatId: turn.threadId,
        status: turn.status,
        trigger: turn.trigger,
        error: turn.error,
        createdAt: iso(turn.createdAt),
        completedAt: iso(turn.completedAt),
      })),
    });
  },
  async johnny_gateway_decisions(ctx, call) {
    const decisions = await koalaJohnnyRead(ctx.deps.prisma, (tx) =>
      koalaJohnnyModelDecisions(tx, {
        max: limitArg(call.args.limit, 30, 10),
        runId: idArg(call.args.run_id),
      }),
    );
    return call.finish({
      decisions: decisions.map((decision) => ({
        at: iso(decision.createdAt),
        agentId: decision.botId,
        purpose: decision.purpose,
        tool: decision.toolName,
        dataClass: decision.dataClass,
        destination: decision.destination,
        outcome: decision.outcome,
        reason: decision.reason,
        durationMs: decision.durationMs === null ? null : Number(decision.durationMs),
        excludedChoices: decision.excludedCount,
        ranAsRequested: decision.usedRequested,
      })),
    });
  },
  async johnny_computers(ctx, call) {
    const computers = await koalaJohnnyRead(ctx.deps.prisma, koalaJohnnyComputers);
    return call.finish({
      computers: computers.map((computer) => ({
        agent: computer.agentName,
        agentId: computer.botId,
        computer: computer.kind ? (computer.state ?? "unknown") : "none",
        runningSince: iso(computer.runningSince),
        updatedAt: iso(computer.updatedAt),
        diskUsedMb:
          computer.diskUsedBytes === null ? null : Math.round(Number(computer.diskUsedBytes) / 1e6),
        diskFreeMb:
          computer.diskFreeBytes === null ? null : Math.round(Number(computer.diskFreeBytes) / 1e6),
      })),
    });
  },
  async johnny_service_health(ctx, call) {
    const started = Date.now();
    const queue = await koalaJohnnyRead(ctx.deps.prisma, koalaJohnnyQueue);
    const databaseMs = Date.now() - started;
    const sandbox = (() => {
      try {
        return ctx.deps.sandbox.describe().id;
      } catch {
        return "unavailable";
      }
    })();
    return call.finish({
      database: { status: "ok", answeredInMs: databaseMs },
      worker: { status: "ok", uptimeMinutes: Math.round(process.uptime() / 60) },
      web: { status: await apiReadiness() },
      computers: { service: sandbox },
      queue: {
        waitingMoreThanTwoMinutes: queue.queuedLate,
        stuckWithExpiredLease: queue.leaseExpired,
        failedInTheLastHour: queue.failedLastHour,
      },
    });
  },
  async johnny_turn_log(ctx, call) {
    // The same check as every other Johnny read, before any line leaves the process.
    await koalaJohnnyRead(ctx.deps.prisma, async () => undefined);
    const runId = idArg(call.args.run_id);
    const lines = koalaRecentLogLines({
      spaceId: ctx.run.spaceId,
      ...(runId ? { runId } : {}),
      limit: limitArg(call.args.limit, 60, 30),
    });
    return call.finish({
      lines,
      note: lines.length
        ? undefined
        : "No kept line: lines are kept only since the worker last started, warnings and errors only.",
    });
  },
  async [KOALA_JOHNNY_HANDOFF_TOOL](ctx, call) {
    const input = KoalaJohnnyHandoffInputSchema.safeParse(call.args);
    if (!input.success)
      return call.finish({ error: "summary is required (at most 600 characters)" });
    // A case starts from a person's own message: one case per message, never from work alone.
    if (!ctx.run.sourceMessageId)
      return call.finish({ error: "A case is passed only when a person asks for it." });
    const turn = input.data.run_id
      ? (
          await koalaJohnnyRead(ctx.deps.prisma, (tx) =>
            koalaJohnnyTurnErrors(tx, { max: 1, runId: input.data.run_id }),
          )
        )[0]
      : undefined;
    try {
      const passed = await koalaJohnnyPassCase(ctx.deps.prisma, ctx.run, {
        kind: "handoff",
        agentBotId: ctx.bot.id,
        chatThreadId: ctx.run.threadId,
        chatBotId: ctx.thread.botId,
        chatGroupId: ctx.thread.groupId,
        sourceRunRef: ctx.run.id,
        sourceMessageRef: ctx.run.sourceMessageId,
        summary: input.data.summary,
        checked: input.data.checked,
        turnRunRef: turn?.runId ?? input.data.run_id ?? null,
        turnAt: turn?.createdAt ?? null,
        turnError: turn?.error ?? input.data.error ?? null,
      });
      return call.finish({
        passed: true,
        caseId: passed.id,
        ...(passed.already ? { already: true } : {}),
        say: "Ho passato il caso alla regia.",
      });
    } catch (error) {
      if (error instanceof KoalaJohnnyLimitError)
        return call.finish({
          error: "Too many cases passed in the last hour. Tell the person to try again later.",
        });
      throw error;
    }
  },
};
