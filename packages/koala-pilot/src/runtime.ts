import { AsyncLocalStorage } from "node:async_hooks";
import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import { ClientError, isRecord, looksLikeCredential } from "@rakazo/core";
import { johnnyEnabled, johnnyReviewer } from "./johnny/protocol.js";

import { gatewayModel, loopbackEndpoint } from "./models/config.js";

type ModelUse = { userId: string; spaceId: string; botId: string; modelId: string };
type Authorize = (use: ModelUse) => Promise<boolean>;
type Settings = { enabled: false } | { enabled: true; endpoint: string };
type RecordModelResponse = (status: number | null) => Promise<void>;
const modelScope = new AsyncLocalStorage<{
  endpoint: string;
  authorize: (id: string) => Promise<RecordModelResponse | undefined>;
}>();

export const pilotEnabled = () => process.env.KOALA_PILOT === "1";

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
export const PILOT_VOICE_DISABLED = "Le funzioni vocali sono disattivate nel pilota Koala.";

export function assertPilotFeatureAvailable(
  feature: "voice" | "phone" | "media" | "meetings" | "systemModel",
) {
  if (!pilotEnabled()) return;
  const messages = {
    voice: PILOT_VOICE_DISABLED,
    phone: "Le chiamate telefoniche sono disattivate nel pilota Koala.",
    media: "La generazione di immagini e video è disattivata nel pilota Koala.",
    meetings: "Le funzioni di riunione sono disattivate nel pilota Koala.",
    systemModel: "Questa chiamata di sistema a un modello è disattivata nel pilota Koala.",
  };
  throw new ClientError("FORBIDDEN", messages[feature], "KOALA_FEATURE_UNAVAILABLE");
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
  ["koala-memoria", "Memoria"],
].map(([id, label]) => ({ id: id!, label: label!, path: `/ext/${id}/`, trusted: false }));

export function pilotNavLinks<T extends { id: string }>(links: T[] | undefined) {
  if (!pilotEnabled()) return links;
  return [
    ...(johnnyEnabled()
      ? [{ id: "koala-officina", label: "Officina", path: "/ext/koala-officina/", trusted: false }]
      : []),
    ...(links ?? []).filter(({ id }) => !pilotLinks.some((link) => link.id === id)),
    ...pilotLinks,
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
  authorizeCall?: (
    use: ModelUse,
    request: AgentRunRequest,
    dispatching: boolean,
  ) => Promise<RecordModelResponse | undefined>,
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
          return authorizeCall?.({ ...use, modelId }, request, true);
        },
      };
      const backup = pilotBackupModel(request.model.id);
      const fallbackModels = backup ? [{ provider: "local", id: backup }] : undefined;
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
    const record = await scope.authorize(modelId);
    const token = process.env.KOALA_GATEWAY_MODELS && process.env.RAKAZO_LOCAL_MODELS_API_KEY;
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

export function pilotToolRefusal(enabled = pilotEnabled()) {
  if (enabled) {
    return {
      code: "koala_pilot_tool_forbidden",
      message: "Questo strumento è bloccato nella prova di Koala Team.",
    };
  }
}
