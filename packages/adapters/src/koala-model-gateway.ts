import { randomUUID } from "node:crypto";
import type { Api, Context, Model, Models, ModelsSimpleStreamOptions } from "@earendil-works/pi-ai";
import { lazyStream } from "@earendil-works/pi-ai";
import type { AgentUsage } from "@rakazo/adapter-kit";
import type { KoalaDataLevel } from "@rakazo/contracts";
import {
  canonicalPiProviderId,
  isKoalaModelDenialReason,
  KOALA_DEFAULT_DATA_LEVEL,
  koalaMaxDataLevel,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  assertKoalaRunPermissionsCurrent,
  koalaLevelRuleForCall,
  koalaRunDataLevel,
  runAsSystem,
} from "@rakazo/db";
import { koalaFingerprintModelApproved } from "./koala-fingerprint-models.js";
import type { ModelProviderConnectionType } from "./model-provider-policy.js";
import { koalaModelDenialMessage, koalaTargetDenial } from "./model-provider-policy.js";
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
  operation?: "transcription" | "synthesis" | "mcp" | "semantic" | "fingerprint";
  memoryServer?: boolean;
  operatorMemoryEndpoint?: boolean;
  localProcess?: boolean;
  operatorVoiceEndpoint?: boolean;
  /**
   * Koala fork, memoria: ricerca unica. The call goes to the installation's own fingerprint
   * service (KOALA_FINGERPRINT_URL, a local address without a way out to the internet).
   */
  operatorFingerprintEndpoint?: boolean;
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
  /**
   * Koala fork, livelli: the highest level of what this call sends, when the caller knows it
   * (for example the sources of a practice). Unknown parts count as Privato, so a call never
   * goes below Privato unless the caller says everything it sends is Pubblico.
   */
  dataLevel?: KoalaDataLevel;
  /** The run whose chat this call carries: the level of its chat, files and tools is read. */
  levelRunId?: string;
};
export interface KoalaGatewayCall extends Identity, KoalaGatewayTarget {}
export type KoalaGatewayDestination = "locale" | "esterno";
/**
 * The rule per level. True admits; false or a reason refuses, and the reason is shown to the
 * person. Today every level admits every provider until the owner and Jack decide.
 */
export type KoalaGatewayRule = (
  call: Readonly<KoalaGatewayCall>,
  level: KoalaDataLevel,
  destination: KoalaGatewayDestination,
) => boolean | string | Promise<boolean | string>;
export const koalaAdmitAllRule: KoalaGatewayRule = () => true;

const LEVEL_NAMES: Record<KoalaDataLevel, string> = {
  pubblico: "Pubblico",
  privato: "Privato",
  riservato: "Riservato",
};
/** Every level refusal starts with this, so the chat can say why nothing was sent. */
export const KOALA_LEVEL_DENIAL_PREFIX = "livello ";

/** The space's table of rules (koala_level_rules), read at every call. */
export function koalaLevelTableRule(db: Pick<PrismaClient, "$queryRaw" | "$executeRaw">) {
  return (async (call, level, destination) => {
    const rule = await koalaLevelRuleForCall(db, call.spaceId!, level);
    const provider = canonicalPiProviderId(call.provider) || call.provider;
    if (rule.providers && !rule.providers.includes(provider))
      return `${KOALA_LEVEL_DENIAL_PREFIX}${LEVEL_NAMES[level]} non ammesso verso ${provider} dalla regola dello spazio`;
    // Koala Gateway cannot tell where a provider's servers are: only the local server passes.
    if (rule.euOnly && destination !== "locale")
      return `${KOALA_LEVEL_DENIAL_PREFIX}${LEVEL_NAMES[level]} solo su server in Europa, e per ${provider} non è verificabile`;
    return true;
  }) satisfies KoalaGatewayRule;
}

/** What the chat shows when a call was refused for its level: nothing left, no backup tried. */
export function koalaLevelDenialChatText(message: string): string | undefined {
  const match = /Koala Gateway: (livello [^\n]*?)\.?(?:\n|$)/.exec(message);
  if (!match) return undefined;
  return `Messaggio non inviato: ${match[1]}. Il modello non ha ricevuto nulla e nessun altro modello è stato provato. Il titolare o un amministratore può cambiare la regola del livello, oppure si può cambiare il livello del documento.`;
}

function destinationOf(call: KoalaGatewayCall): KoalaGatewayDestination {
  return call.localProcess ||
    // The installation's own fingerprint service: its address is checked to be local when the
    // service is read from the settings (koala-fingerprint-service.ts).
    (call.operation === "fingerprint" && call.operatorFingerprintEndpoint) ||
    koalaLoopback(call.endpoint ?? (call.provider === "local" ? localBaseUrl() : undefined))
    ? "locale"
    : "esterno";
}

async function denial(
  call: KoalaGatewayCall,
  level: KoalaDataLevel,
  rule?: KoalaGatewayRule,
): Promise<string | undefined> {
  if (!call.userId?.trim()) return "identità mancante";
  if (!call.spaceId?.trim()) return "spazio mancante";
  if (!rule) return "regola mancante";
  const verdict = await rule(call, level, destinationOf(call));
  if (verdict !== true) return typeof verdict === "string" ? verdict : "regola di livello";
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
  if (call.operation === "fingerprint") {
    // Only the operator's own service, and only a model the owner approved after a measure.
    if (!call.operatorFingerprintEndpoint)
      return "servizio di impronte non configurato dal gestore";
    return koalaFingerprintModelApproved(call.provider, call.model)
      ? undefined
      : "modello di impronte non approvato";
  }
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
  /** Koala fork, livelli: the highest level of what the call sends. */
  dataLevel: KoalaDataLevel;
  destination: KoalaGatewayDestination;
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
  /** The level of a call a run makes (its chat, its files, what its tools reached). */
  runLevel?(runId: string): Promise<KoalaDataLevel>;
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
        VALUES (${r.id},${r.userId},${r.spaceId},${r.botId},${r.purpose},${r.toolName},${r.dataLevel},${r.destination},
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
          runLevel: (runId: string) =>
            koalaRunDataLevel(reader as Pick<PrismaClient, "$queryRaw" | "$executeRaw">, runId),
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
/** A refusal of the rule of a level: final, no backup model is tried. */
export class KoalaLevelDeniedError extends KoalaModelDeniedError {}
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
  /** The level a call carries: what the caller knows, its run's level, never below Privato. */
  private async levelOf(call: KoalaGatewayCall): Promise<KoalaDataLevel> {
    if (!call.levelRunId) return call.dataLevel ?? KOALA_DEFAULT_DATA_LEVEL;
    if (!this.store.runLevel) return koalaMaxDataLevel([call.dataLevel, KOALA_DEFAULT_DATA_LEVEL]);
    try {
      return koalaMaxDataLevel([call.dataLevel, await this.store.runLevel(call.levelRunId)]);
    } catch (error) {
      throw new KoalaAuditUnavailable(error);
    }
  }
  async begin(call: KoalaGatewayCall, preflight = false) {
    const dataLevel = await this.levelOf(call);
    let reason = await denial(call, dataLevel, this.rule);
    if (!reason)
      try {
        await assertKoalaRunPermissionsCurrent();
      } catch {
        reason = "I permessi dell’ufficio sono cambiati o non sono verificabili.";
      }
    const levelDenied = reason?.startsWith(KOALA_LEVEL_DENIAL_PREFIX) ?? false;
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
        dataLevel,
        destination: destinationOf(call),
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
    if (reason)
      throw levelDenied
        ? new KoalaLevelDeniedError(`Koala Gateway: ${reason}.`)
        : new KoalaModelDeniedError(
            // A refusal of the model itself says which model, why and what to choose instead.
            isKoalaModelDenialReason(reason)
              ? koalaModelDenialMessage(call.provider, call.model, reason, call.method)
              : `Koala Gateway: ${reason}.`,
          );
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
  // Clients without reads (narrow test stores) keep the phase-1 rule: every level admitted.
  const reader = prisma as unknown as Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
  return new KoalaModelGateway(
    koalaAuditStore(prisma),
    typeof reader.$queryRaw === "function" ? koalaLevelTableRule(reader) : koalaAdmitAllRule,
  );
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
  /** The run whose chat the call carries: the call takes that run's level. */
  levelRunId?: string;
  /** Koala fork, chat di pratica: the level the caller knows the call sends. */
  dataLevel?: KoalaDataLevel;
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
    levelRunId: scope?.levelRunId,
    dataLevel: scope?.dataLevel,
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
