import { AsyncLocalStorage } from "node:async_hooks";
import type {
  AdapterContext,
  AgentRunModel,
  AgentRunRequest,
  AgentRuntime,
  AgentRuntimeEvent,
} from "@secondfire/adapter-kit";
import { WORKSPACE_APPS } from "@secondfire/contracts";
import {
  ClientError,
  isRecord,
  isSecondfirePilot,
  looksLikeCredential,
  readSecondfireEnv,
  readSecondfireEnvExact,
} from "@secondfire/core";
import { johnnyEnabled, johnnyReviewer } from "./johnny/protocol.js";

import { gatewayModel, loopbackEndpoint, pilotModelConfigured } from "./models/config.js";

type ModelUse = { userId: string; spaceId: string; botId: string; modelId: string };
type Authorize = (use: ModelUse) => Promise<boolean>;
type Settings = { enabled: false } | { enabled: true; endpoint?: string };
type RecordModelResponse = (status: number | null) => Promise<void>;
/** The guarded turn a tool runs in, for extra calls to the model that drives it. */
export type PilotTurn = {
  /** The model of the turn's latest call: the chosen one, its computer model or a backup. */
  model: () => AgentRunModel;
  /** Runs one extra call under the turn's own grants, chat rule, data level and accounting. */
  run: (
    call: AgentRuntime["run"],
    model: AgentRunModel,
    signal: AbortSignal,
  ) => AsyncIterable<AgentRuntimeEvent>;
};
const modelScope = new AsyncLocalStorage<{
  endpoint: string | undefined;
  authorize: (id: string) => Promise<RecordModelResponse | undefined>;
  turn: PilotTurn;
}>();

/** Undefined outside a guarded turn, so nothing can call a model without its checks. */
export const pilotTurn = () => modelScope.getStore()?.turn;

export const pilotEnabled = () => isSecondfirePilot();

/** Live control without a bot chat has no data level, so the pilot needs the installation to allow it. */
export const pilotLiveWithoutChatAllowed = () =>
  !pilotEnabled() || readSecondfireEnv("LIVE_WITHOUT_CHAT") === "1";

/** Memory recall during tool work can ask a paid model; the pilot needs the installation to choose it. */
export const pilotLiveMemoryModelAllowed = () =>
  !pilotEnabled() || readSecondfireEnv("LIVE_MEMORY_MODEL") === "1";

const OFF_CATALOG_VALUES = new Set(["off", "false", "none", "0", "no"]);

export function pilotPublicMcpDirectoryAllowed(source: NodeJS.ProcessEnv = process.env): boolean {
  const configured = source.INTEGRATIONS_CATALOG_URL?.trim();
  if (configured && OFF_CATALOG_VALUES.has(configured.toLowerCase())) return false;
  if (!isSecondfirePilot(source)) return true;
  return Boolean(configured);
}

export function pilotWorkspaceAppEnabled(app: string): boolean {
  if (!pilotEnabled() || !WORKSPACE_APPS.some(({ id }) => id === app)) return true;
  return !(readSecondfireEnvExact("DISABLED_WORKSPACE_APPS") ?? "")
    .split(",")
    .some((value) => value.trim() === app);
}

export function pilotServiceHealth(
  analytics: unknown,
  cloudAgent: string | undefined,
  partner: unknown,
) {
  if (pilotEnabled()) {
    return {
      analytics: Boolean(analytics),
      cloudAgent: cloudAgent ?? null,
      partnerProgram: Boolean(partner),
    };
  }
}

export function pilotBackupModel(id: string) {
  const backup = gatewayModel(id)?.backup;
  return backup && backup !== id ? backup : undefined;
}
export const isJohnnyAccount = (userId: string) => pilotEnabled() && userId === johnnyReviewer();

const pilotLinks = [
  ["guida", "Guida"],
  ["koala-news", "Novità"],
  ["koala-aspetto", "Aspetto"],
  ["koala-models", "Modelli aziendali"],
  ["koala-permissions", "Livelli e approvazioni"],
  ["koala-projects", "Progetti"],
  ["koala-chats", "Pratiche"],
  ["koala-teams", "Squadre"],
].map(([id, label]) => ({ id: id!, label: label!, path: `/ext/${id}/`, trusted: false }));

const secondfireMemoryLink = {
  id: "koala-memoria",
  label: "Memoria",
  path: "/ext/koala-memoria/",
  trusted: false,
};

/** Without an active organization memory connection, Memoria Koala stays hidden (Decision 2A). */
export function pilotSecondfireMemoryEnabled(): Promise<boolean> {
  return Promise.resolve(false);
}

export function pilotNavLinks<T extends { id: string }>(
  links: T[] | undefined,
  options?: { koalaMemory?: boolean },
) {
  if (!pilotEnabled()) return links;
  const showWorkshop = johnnyEnabled();
  const activePilotLinks = options?.koalaMemory
    ? [...pilotLinks, secondfireMemoryLink]
    : pilotLinks;
  return [
    ...(showWorkshop
      ? [{ id: "koala-officina", label: "Officina", path: "/ext/koala-officina/", trusted: false }]
      : []),
    ...(links ?? []).filter(
      ({ id }) =>
        !(showWorkshop && id === "koala-officina") &&
        id !== secondfireMemoryLink.id &&
        !pilotLinks.some((link) => link.id === id),
    ),
    ...activePilotLinks,
  ];
}

export function assertPilotImportAllowed(items: readonly unknown[]) {
  if (!pilotEnabled()) return;
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (
      item.containsKey === true ||
      [item.content, item.title, item.description].some(
        (value) => typeof value === "string" && looksLikeCredential(value),
      )
    ) {
      throw new ClientError(
        "BAD_REQUEST",
        "Rimuovi la chiave dal testo da importare e inseriscila a parte.",
        "KOALA_IMPORT_KEY_IN_TEXT",
      );
    }
  }
}

function pilotSettings(): Settings {
  if (!pilotEnabled()) return { enabled: false };
  const configured = process.env.RAKAZO_LOCAL_MODELS_URL;
  const endpoint = configured ? loopbackEndpoint(configured, "/v1") : undefined;
  if (readSecondfireEnv("GATEWAY_MODELS") && !process.env.RAKAZO_LOCAL_MODELS_API_KEY?.trim())
    throw new Error("Koala Gateway requires RAKAZO_LOCAL_MODELS_API_KEY");
  return { enabled: true, endpoint };
}

class PilotModelForbiddenError extends ClientError {
  constructor() {
    super(
      "FORBIDDEN",
      "Questo modello non è concesso alla persona e all’agente.",
      "KOALA_MODEL_FORBIDDEN",
    );
  }
}

export function guardedPilotRuntime(
  runtime: AgentRuntime,
  canUse: Authorize,
  settings = pilotSettings(),
  authorizeCall?: (
    use: ModelUse,
    request: AgentRunRequest,
    dispatching: boolean,
    model: AgentRunModel,
    turnLocation: AdapterContext["modelLocation"],
  ) => Promise<RecordModelResponse | undefined>,
): AgentRuntime {
  if (!settings.enabled) return runtime;
  return {
    describe: () => runtime.describe(),
    abort: (runId) => runtime.abort(runId),
    async *run(request, context) {
      if (!context?.userId || !context.spaceId) {
        throw new PilotModelForbiddenError();
      }
      const { userId, spaceId } = context;
      const authorize = async (modelId: string) => {
        if (!(await canUse({ userId, spaceId, botId: request.botId, modelId }))) {
          throw new PilotModelForbiddenError();
        }
      };
      const identity = { userId, spaceId, botId: request.botId };
      const company = (model: AgentRunModel) => model.provider === "local" && !model.connectionId;
      const originalModel = request.model;
      let selectedModel = originalModel;
      const steered = new Set<string>();
      const currentRequest = () => ({
        ...request,
        history: [
          ...request.history,
          ...Array.from(steered, (id) => ({
            id,
            role: "user" as const,
            content: "",
          })),
        ],
      });
      const checkModel = async (model: AgentRunModel) => {
        await request.beforeModelCall?.(model);
        await authorizeCall?.(
          { ...identity, modelId: model.id },
          currentRequest(),
          false,
          model,
          context.modelLocation,
        );
        if (company(model)) {
          await authorize(model.id);
          if (!settings.endpoint) throw new PilotModelForbiddenError();
        }
        selectedModel = model;
      };
      await checkModel(originalModel);
      const scope = {
        endpoint: settings.endpoint,
        async authorize(modelId: string) {
          if (!company(selectedModel) || modelId !== selectedModel.id)
            throw new PilotModelForbiddenError();
          await authorize(modelId);
          return authorizeCall?.(
            { ...identity, modelId },
            currentRequest(),
            true,
            selectedModel,
            context.modelLocation,
          );
        },
        turn: {
          model: () => selectedModel,
          run: (call: AgentRuntime["run"], model: AgentRunModel, signal: AbortSignal) =>
            guardedPilotRuntime(
              { describe: () => runtime.describe(), abort: async () => {}, run: call },
              canUse,
              settings,
              authorizeCall,
            ).run(
              {
                botId: request.botId,
                threadId: request.threadId,
                runId: request.runId,
                sourceMessageId: request.sourceMessageId,
                usageOperationKind: request.usageOperationKind,
                onUsage: request.onUsage,
                beforeModelCall: request.beforeModelCall,
                history: currentRequest().history,
                prompt: "",
                instructions: "",
                tools: [],
                model,
              },
              { ...context, signal },
            ),
        },
      };
      const backup = company(originalModel) ? pilotBackupModel(originalModel.id) : undefined;
      const stream = modelScope.run(scope, () =>
        runtime
          .run(
            {
              ...request,
              model: company(originalModel)
                ? { ...originalModel, billing: "organization" }
                : originalModel,
              beforeModelCall: checkModel,
              claimSteering:
                request.claimSteering &&
                (async (seen) => {
                  const items = await request.claimSteering!(seen);
                  for (const item of items) steered.add(item.messageId);
                  if (items.length) await checkModel(selectedModel);
                  return items;
                }),
              ...(backup && {
                async resolveFallbackModel(provider: string, id: string, connectionId?: string) {
                  if (provider === "local" && id === backup && !connectionId) {
                    await authorize(id);
                    return {
                      provider,
                      id,
                      apiKey: process.env.RAKAZO_LOCAL_MODELS_API_KEY,
                      billing: "organization" as const,
                    };
                  }
                  if (!request.resolveFallbackModel) throw new PilotModelForbiddenError();
                  return request.resolveFallbackModel(provider, id, connectionId);
                },
              }),
            },
            context,
          )
          [Symbol.asyncIterator](),
      );
      try {
        for (;;) {
          const next = await modelScope.run(scope, () => stream.next());
          if (next.done) return;
          yield next.value;
        }
      } finally {
        await modelScope.run(scope, () => stream.return?.());
      }
    },
  };
}

export function pilotModelFetch(
  transport: typeof fetch,
  modelId: string,
  enabled = pilotEnabled() && pilotModelConfigured(modelId),
): typeof fetch {
  if (!enabled) return transport;
  return async (input, init) => {
    const scope = modelScope.getStore();
    const url = input instanceof Request ? input.url : String(input);
    if (!scope?.endpoint || url !== `${scope.endpoint}/chat/completions`) {
      throw new PilotModelForbiddenError();
    }
    const record = await scope.authorize(modelId);
    const token = readSecondfireEnv("GATEWAY_MODELS") && process.env.RAKAZO_LOCAL_MODELS_API_KEY;
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    if (token) headers.set("authorization", `Bearer ${token}`);
    let response: Response;
    try {
      response = await transport(input, { ...init, headers, redirect: "error" });
    } catch (error) {
      await record?.(null);
      throw error;
    }
    await record?.(response.status);
    return response;
  };
}

export { gatewayRouteLocation } from "./models/config.js";
