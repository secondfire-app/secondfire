import { randomUUID } from "node:crypto";
import type { Api, Context, Model, Models, ModelsSimpleStreamOptions } from "@earendil-works/pi-ai";
import { lazyStream } from "@earendil-works/pi-ai";
import type { AgentUsage } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import type { ModelProviderConnectionType } from "./model-provider-policy.js";
import { koalaTargetDenial } from "./model-provider-policy.js";
import { koalaLoopback, localBaseUrl } from "./runtime/pi/models/pi-local-provider-id.js";

type Identity = { userId?: string; spaceId?: string; botId?: string };
export type KoalaGatewayTarget = {
  provider: string;
  model: string;
  method?: ModelProviderConnectionType;
  requestedProvider?: string;
  requestedModel?: string;
  purpose: string;
  toolName?: string;
  endpoint?: string;
  operation?: "transcription" | "synthesis" | "mcp" | "semantic";
  memoryServer?: boolean;
  operatorMemoryEndpoint?: boolean;
  localProcess?: boolean;
  operatorVoiceEndpoint?: boolean;
  /**
   * Koala fork, memoria fase 5: the loop (koala_work_loops) this call belongs to. The gateway
   * lets it go only while the loop runs, inside its budget, with a round open, and counts its
   * tokens against that budget.
   */
  loopId?: string;
  /**
   * Koala fork, memoria fase 5: the run whose answer this call is. Each such call is one step of
   * the run's turn loop (koala_turn_step): only the goal and the budget end it.
   */
  turnRunId?: string;
};
export interface KoalaGatewayCall extends Identity, KoalaGatewayTarget {}
export type KoalaGatewayRule = (
  call: Readonly<KoalaGatewayCall>,
  dataClass: "non classificato",
) => boolean;
export const koalaUnclassifiedRule: KoalaGatewayRule = () => true;

function denial(call: KoalaGatewayCall, rule?: KoalaGatewayRule): string | undefined {
  if (!call.userId?.trim()) return "identità mancante";
  if (!call.spaceId?.trim()) return "spazio mancante";
  if (!rule) return "regola mancante";
  if (!rule(call, "non classificato")) return "regola di classe";
  if (call.operation === "semantic") return "modello non verificabile";
  if (call.operation === "mcp") {
    if (
      call.memoryServer &&
      !call.localProcess &&
      !koalaLoopback(call.endpoint) &&
      !call.operatorMemoryEndpoint
    )
      return "memoria remota non configurata dal gestore";
    return;
  }
  if (call.operation === "synthesis") {
    if (call.provider === "macos" && call.localProcess) return;
    return call.model && call.operatorVoiceEndpoint
      ? undefined
      : "destinatario o modello vocale non configurato dal gestore";
  }
  if (!call.model || !call.provider) return "modello non verificabile";
  if (call.operation === "transcription") {
    return koalaLoopback(call.endpoint) || call.operatorVoiceEndpoint
      ? undefined
      : "destinatario vocale non configurato dal gestore";
  }
  if (!call.method) return "credenziale non disponibile";
  return koalaTargetDenial(call.provider, call.model, call.method, call.endpoint);
}

// Database writes take typed metadata only. Provider errors, prompts, URLs and credentials never enter SQL.
export type KoalaDecision = {
  id: string;
  userId: string | null;
  spaceId: string | null;
  botId: string | null;
  toolName: string | null;
  purpose: string;
  destination: "locale" | "esterno";
  requestedProvider: string;
  requestedModel: string;
  usedProvider: string | null;
  usedModel: string | null;
  excluded: { provider: string; model: string; reason: string }[];
  reason: string | null;
  loopId?: string | null;
};
type Usage = Pick<AgentUsage, "inputTokens" | "outputTokens" | "costUsd">;
export type KoalaAuditStore = {
  begin(record: KoalaDecision): Promise<void>;
  /** Why a loop's call may not go (null when it may): its exits are the database's. */
  loopAdmits?(loopId: string): Promise<string | null>;
  loopCharge?(loopId: string, tokens: number): Promise<void>;
  /** One step of a run's turn loop, started on its first call: the loop, and why not if not. */
  turnStep?(
    runId: string,
    budget: KoalaTurnBudget,
  ): Promise<{ loopId: string | null; reason: string | null }>;
  end(
    id: string,
    outcome: "completed" | "failed",
    elapsed: number,
    usage?: Partial<Usage>,
  ): Promise<void>;
};

export function koalaAuditStore(prisma: Pick<PrismaClient, "$executeRaw">): KoalaAuditStore {
  // Only a loop's calls read: the stores handed a narrower client never get one.
  const reader = prisma as unknown as Pick<PrismaClient, "$queryRaw">;
  return {
    async begin(r) {
      await runAsSystem(
        "record model gate decision",
        () => prisma.$executeRaw`
        INSERT INTO koala_model_decisions (id,"userId","spaceId","botId",purpose,"toolName","dataClass",destination,
          "requestedProvider","requestedModel","usedProvider","usedModel",excluded,outcome,reason,"durationMs","loopId")
        VALUES (${r.id},${r.userId},${r.spaceId},${r.botId},${r.purpose},${r.toolName},'non classificato',${r.destination},
          ${r.requestedProvider},${r.requestedModel},${r.usedProvider},${r.usedModel},${JSON.stringify(r.excluded)}::jsonb,
          ${r.reason ? "denied" : "started"},${r.reason},${r.reason ? 0 : null}::bigint,${r.loopId ?? null})`,
      );
    },
    async loopAdmits(loopId) {
      const [row] = await runAsSystem(
        "koala loop: may this model call go",
        () => reader.$queryRaw<Array<{ reason: string | null }>>`
          SELECT koala_loop_admits(${loopId}) AS reason`,
      );
      return row?.reason ?? null;
    },
    ...(typeof reader.$queryRaw === "function"
      ? {
          async turnStep(runId: string, budget: KoalaTurnBudget) {
            const [row] = await runAsSystem(
              "koala turn: one step of a run's answer",
              () => reader.$queryRaw<Array<{ loopId: string | null; reason: string | null }>>`
                SELECT loop_id AS "loopId", reason FROM koala_turn_step(${runId}, ${budget.steps}::integer,
                  ${budget.ms}::bigint, ${budget.tokens}::bigint)`,
            );
            return { loopId: row?.loopId ?? null, reason: row?.reason ?? null };
          },
        }
      : {}),
    async loopCharge(loopId, tokens) {
      await runAsSystem(
        "koala loop: count a model call's tokens",
        () =>
          reader.$queryRaw`SELECT koala_loop_charge(${loopId}, ${Math.max(0, Math.round(tokens))}::bigint) AS used`,
      );
    },
    async end(id, outcome, elapsed, usage) {
      await runAsSystem(
        "finish model gate decision",
        () => prisma.$executeRaw`
        UPDATE koala_model_decisions SET outcome=${outcome},"durationMs"=${elapsed}::bigint,
          "inputTokens"=${usage?.inputTokens ?? null}::bigint, "outputTokens"=${usage?.outputTokens ?? null}::bigint,
          "costUsd"=${usage?.costUsd ?? null}::numeric WHERE id=${id} AND outcome='started'`,
      );
    },
  };
}

/**
 * Koala fork, memoria fase 5 (decisione del 19/11): the budget of an agent's turn in a chat.
 * Steps are answer calls of one run: MAX_TOOL_CALLS_PER_TURN when the operator set it (the cap
 * Koala already had for a turn), else 250. Time is one attempt's ceiling the job queue already
 * had: 3 h 50 min, then the queue fails the attempt. Tokens had no cap: 5,000,000 per run.
 */
export type KoalaTurnBudget = { steps: number; ms: number; tokens: number };
export const KOALA_TURN_DEFAULT_STEPS = 250;
export const KOALA_TURN_DEFAULT_MS = 3 * 60 * 60 * 1000 + 50 * 60 * 1000;
export const KOALA_TURN_DEFAULT_TOKENS = 5_000_000;
export function koalaTurnBudget(env: NodeJS.ProcessEnv = process.env): KoalaTurnBudget {
  const cap = Number(env.MAX_TOOL_CALLS_PER_TURN?.trim() || 0);
  return {
    steps:
      Number.isFinite(cap) && cap > 0 ? Math.min(1000, Math.floor(cap)) : KOALA_TURN_DEFAULT_STEPS,
    ms: KOALA_TURN_DEFAULT_MS,
    tokens: KOALA_TURN_DEFAULT_TOKENS,
  };
}

export class KoalaModelDeniedError extends Error {}
export class KoalaAuditUnavailable extends Error {
  constructor(cause?: unknown) {
    super("Koala Gateway: registro delle decisioni non disponibile.", { cause });
  }
}

export class KoalaModelGateway {
  constructor(
    private readonly store: KoalaAuditStore,
    private readonly rule?: KoalaGatewayRule,
  ) {}
  async begin(call: KoalaGatewayCall, preflight = false) {
    let reason = denial(call, this.rule);
    let chargedLoop = call.loopId;
    if (!reason && call.turnRunId && !call.loopId && this.store.turnStep) {
      try {
        const step = await this.store.turnStep(call.turnRunId, koalaTurnBudget());
        reason = step.reason ?? undefined;
        chargedLoop = step.loopId ?? undefined;
      } catch (error) {
        throw new KoalaAuditUnavailable(error);
      }
    }
    if (!reason && call.loopId) {
      if (!this.store.loopAdmits) reason = "ciclo non verificabile";
      else
        try {
          reason = (await this.store.loopAdmits(call.loopId)) ?? undefined;
        } catch (error) {
          throw new KoalaAuditUnavailable(error);
        }
    }
    const id = randomUUID();
    const started = performance.now();
    const requestedProvider = call.requestedProvider ?? call.provider;
    const requestedModel = call.requestedModel ?? call.model;
    const excluded = reason
      ? [{ provider: call.provider, model: call.model, reason }]
      : requestedProvider !== call.provider || requestedModel !== call.model
        ? [{ provider: requestedProvider, model: requestedModel, reason: "riserva configurata" }]
        : [];
    try {
      await this.store.begin({
        id,
        userId: call.userId ?? null,
        spaceId: call.spaceId ?? null,
        botId: call.botId ?? null,
        purpose: call.purpose,
        toolName:
          call.toolName && /^[a-zA-Z0-9_.-]{1,128}$/.test(call.toolName) ? call.toolName : null,
        destination:
          call.localProcess ||
          koalaLoopback(call.endpoint ?? (call.provider === "local" ? localBaseUrl() : undefined))
            ? "locale"
            : "esterno",
        requestedProvider,
        requestedModel,
        usedProvider: reason || preflight ? null : call.provider,
        usedModel: reason || preflight ? null : call.model || null,
        excluded,
        reason: reason ?? null,
        loopId: chargedLoop ?? null,
      });
    } catch (error) {
      throw new KoalaAuditUnavailable(error);
    }
    if (reason) throw new KoalaModelDeniedError(`Koala Gateway: ${reason}.`);
    return async (outcome: "completed" | "failed", usage?: Partial<Usage>) => {
      await this.store.end(id, outcome, Math.round(performance.now() - started), usage);
      const tokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);
      if (chargedLoop && tokens > 0) await this.store.loopCharge?.(chargedLoop, tokens);
    };
  }
  async check(call: KoalaGatewayCall) {
    const end = await this.begin(call, true);
    await end("completed");
  }
  async call<T>(
    call: KoalaGatewayCall,
    send: () => Promise<T>,
    metrics?: (result: T) => Partial<Usage> | undefined,
  ) {
    const end = await this.begin(call);
    let result: T;
    try {
      result = await send();
    } catch (error) {
      await end("failed");
      throw error;
    }
    await end("completed", metrics?.(result));
    return result;
  }
}
export function koalaGateway(prisma: Pick<PrismaClient, "$executeRaw">) {
  return new KoalaModelGateway(koalaAuditStore(prisma), koalaUnclassifiedRule);
}
/** Preflights and the sender use the actual saved credential kind, including expired connections. */
export function koalaCredentialTarget(
  secret: import("./models/model-secret.js").StoredModelSecret | undefined,
  personal: boolean,
) {
  if (!secret) return { method: personal ? undefined : ("api-key" as const) };
  if (secret.kind === "oauth")
    return { method: secret.reconnectRequired ? undefined : ("oauth" as const) };
  return {
    method: "api-key" as const,
    endpoint: secret.kind === "openai_compatible" ? secret.baseUrl : undefined,
  };
}
export function requireKoalaGateway(gateway?: KoalaModelGateway) {
  if (!gateway) throw new KoalaAuditUnavailable();
  return gateway;
}

/** A tool may declare inference in its MCP name, description or structured metadata. */
export function koalaMcpOperation(tool: {
  name: string;
  description?: string;
  _meta?: Record<string, unknown>;
}) {
  const semantic =
    /(?:^|[^a-z])(?:embeddings?|embed|semantic[_ -](?:search|recall|index|retrieval)|ricerca[_ -]semantica|calcol[a-z]* (?:le )?impronte)(?:[^a-z]|$)/i;
  return (
    semantic.test(tool.name) ||
    /semantic (?:search|recall|index|retrieval)|ricerca semantica/i.test(tool.description ?? "") ||
    /(?:compute|generate|calculate|create|calcola|genera)\s+(?:text\s+|vector\s+|le\s+)?(?:embeddings?|impronte)/i.test(
      tool.description ?? "",
    ) ||
    tool._meta?.embeddings === true ||
    tool._meta?.semantic === true
  );
}
export function koalaMcpCall<T>(
  prisma: Pick<PrismaClient, "$executeRaw">,
  actor: Identity,
  target: {
    tool: { name: string; description?: string; _meta?: Record<string, unknown> };
    provider: string;
    endpoint?: string;
    localProcess?: boolean;
    memoryServer: boolean;
    operatorMemoryEndpoint: boolean;
  },
  send: () => Promise<T>,
) {
  return koalaGateway(prisma).call(
    {
      userId: actor.userId,
      spaceId: actor.spaceId,
      botId: actor.botId,
      provider: target.provider,
      model: "",
      purpose: "strumento MCP",
      toolName: target.tool.name,
      endpoint: target.endpoint,
      operation: koalaMcpOperation(target.tool) ? "semantic" : "mcp",
      localProcess: target.localProcess,
      memoryServer: target.memoryServer,
      operatorMemoryEndpoint: target.operatorMemoryEndpoint,
    },
    send,
  );
}

// SDK buffering and retries stay upstream. A result is delivered after the terminal audit write.
export type PiGatewayScope = {
  gateway?: KoalaModelGateway;
  actor?: Identity;
  purpose: string;
  method: ModelProviderConnectionType;
  requestedProvider?: string;
  requestedModel?: string;
  /** The run whose answer this is: each call is a step of its turn loop. */
  turnRunId?: string;
};
export function koalaPiStream(
  scope: PiGatewayScope | undefined,
  models: Models,
  model: Model<Api>,
  context: Context,
  options?: ModelsSimpleStreamOptions,
) {
  return lazyStream(model, () => koalaPiSource(scope, models, model, context, options));
}

export async function koalaPiSource(
  scope: PiGatewayScope | undefined,
  models: Models,
  model: Model<Api>,
  context: Context,
  options?: ModelsSimpleStreamOptions,
) {
  const end = await requireKoalaGateway(scope?.gateway).begin({
    userId: scope?.actor?.userId,
    spaceId: scope?.actor?.spaceId,
    botId: scope?.actor?.botId,
    purpose: scope?.purpose ?? "modello",
    method: scope?.method ?? "api-key",
    provider: model.provider,
    model: model.id,
    endpoint: model.baseUrl,
    requestedProvider: scope?.requestedProvider,
    requestedModel: scope?.requestedModel,
    turnRunId: scope?.turnRunId,
  });
  let inner: ReturnType<Models["streamSimple"]>;
  try {
    inner = models.streamSimple(model, context, options);
  } catch (error) {
    await end("failed");
    throw error;
  }
  return {
    async *[Symbol.asyncIterator]() {
      let finished = false;
      try {
        for await (const event of inner) {
          if (event.type === "done" || event.type === "error") {
            const message = event.type === "done" ? event.message : event.error;
            finished = true;
            await end(event.type === "error" ? "failed" : "completed", {
              inputTokens: message.usage?.input,
              outputTokens: message.usage?.output,
              costUsd: message.usage?.cost?.total,
            });
          }
          yield event;
        }
      } finally {
        if (!finished) await end("failed");
      }
    },
    result: () => inner.result(),
  };
}

export async function koalaDecisionRequest<T>(
  gateway: KoalaModelGateway | undefined,
  actor: Identity,
  provider: string,
  model: string,
  operation: () => Promise<T>,
  metrics: (result: T) => Partial<Usage> | undefined,
) {
  return requireKoalaGateway(gateway).call(
    { ...actor, provider, model, method: "api-key", purpose: "permessi" },
    operation,
    metrics,
  );
}
