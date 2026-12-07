import { AsyncLocalStorage } from "node:async_hooks";
import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import { ClientError, isRecord, looksLikeCredential } from "@rakazo/core";
import { johnnyEnabled, johnnyReviewer } from "./johnny/protocol.js";

import { gatewayModel, loopbackEndpoint } from "./models/config.js";

type ModelUse = { userId: string; spaceId: string; botId: string; modelId: string };
type Authorize = (use: ModelUse) => Promise<boolean>;
type Settings = { enabled: false } | { enabled: true; endpoint: string };
const modelScope = new AsyncLocalStorage<{
  endpoint: string;
  authorize: (id: string) => Promise<void>;
}>();

export const pilotEnabled = () => process.env.KOALA_PILOT === "1";
export const isJohnnyAccount = (userId: string) => pilotEnabled() && userId === johnnyReviewer();

export function pilotNavLinks<T extends { id: string }>(links: T[] | undefined) {
  if (!pilotEnabled()) return links;
  return [
    ...(johnnyEnabled()
      ? [{ id: "koala-officina", label: "Officina", path: "/app/x/koala-officina", trusted: false }]
      : []),
    ...(links ?? []).filter(({ id }) => id !== "koala-memoria"),
    { id: "koala-memoria", label: "Memoria", path: "/ext/koala-memoria/", trusted: false },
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
  const endpoint = loopbackEndpoint(process.env.RAKAZO_LOCAL_MODELS_URL ?? "", "/v1");
  if (
    !(process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST ?? "")
      .split(",")
      .some((id) => id.trim() === "local")
  )
    throw new Error("Koala pilot requires local in RAKAZO_MODEL_PROVIDER_ALLOWLIST");
  if (process.env.KOALA_GATEWAY_MODELS && !process.env.RAKAZO_LOCAL_MODELS_API_KEY?.trim())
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
  authorizeCall?: (use: ModelUse, request: AgentRunRequest, dispatching: boolean) => Promise<void>,
): AgentRuntime {
  if (!settings.enabled) return runtime;
  return {
    describe: () => runtime.describe(),
    abort: (runId) => runtime.abort(runId),
    async *run(request, context) {
      if (request.model.provider !== "local" || !context?.userId || !context.spaceId) {
        throw new PilotModelForbiddenError();
      }
      const { userId, spaceId } = context;
      const authorize = async (modelId: string) => {
        if (!(await canUse({ userId, spaceId, botId: request.botId, modelId }))) {
          throw new PilotModelForbiddenError();
        }
      };
      await authorize(request.model.id);
      const use = { userId, spaceId, botId: request.botId, modelId: request.model.id };
      await authorizeCall?.(use, request, false);
      const scope = {
        endpoint: settings.endpoint,
        async authorize(modelId: string) {
          await authorize(modelId);
          await authorizeCall?.({ ...use, modelId }, request, true);
        },
      };
      const backup = gatewayModel(request.model.id)?.backup;
      const fallbackModels =
        backup && backup !== request.model.id ? [{ provider: "local", id: backup }] : undefined;
      const stream = modelScope.run(scope, () =>
        runtime
          .run(
            {
              ...request,
              model: { ...request.model, billing: "organization" },
              computerModel: undefined,
              fallbackModels,
              resolveFallbackModel: fallbackModels
                ? async (_provider, id) => {
                    await authorize(id);
                    return {
                      provider: "local",
                      id,
                      apiKey: process.env.RAKAZO_LOCAL_MODELS_API_KEY,
                      billing: "organization",
                    };
                  }
                : undefined,
              resolveModel: undefined,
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
  enabled = pilotEnabled(),
): typeof fetch {
  if (!enabled) return transport;
  return async (input, init) => {
    const scope = modelScope.getStore();
    const url = input instanceof Request ? input.url : String(input);
    if (!scope || url !== `${scope.endpoint}/chat/completions`) {
      throw new PilotModelForbiddenError();
    }
    await scope.authorize(modelId);
    const token = process.env.KOALA_GATEWAY_MODELS && process.env.RAKAZO_LOCAL_MODELS_API_KEY;
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    if (token) headers.set("authorization", `Bearer ${token}`);
    return transport(input, { ...init, headers, redirect: "error" });
  };
}

export function pilotToolRefusal(enabled = pilotEnabled()) {
  if (enabled) {
    return {
      code: "koala_pilot_tool_forbidden",
      message: "Questo strumento è bloccato nella prova di Koala Team.",
    };
  }
}
