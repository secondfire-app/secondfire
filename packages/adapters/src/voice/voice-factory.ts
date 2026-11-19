import type { VoiceProvider, VoiceUsage } from "@rakazo/adapter-kit";
import type { VoiceCatalogEntry } from "@rakazo/contracts";
import { requireKoalaGateway } from "../koala-model-gateway.js";
import { parseOpenAiCompatibleVoiceSecret } from "../providers/voice/openai-compatible/openai-compatible-voice.js";
import type { VoiceConnectionFields, VoiceProviderOptions } from "./voice-provider-descriptor.js";
import type { VoiceProviderId } from "./voice-providers.js";
import { knownVoiceProvider, voiceProviders } from "./voice-providers.js";

export function listVoiceCatalog(options: VoiceProviderOptions = {}): VoiceCatalogEntry[] {
  return Object.entries(voiceProviders).flatMap(([id, provider]) =>
    (provider.available?.() ?? true) && (provider.listed?.(options) ?? true)
      ? [{ id, ...provider.catalog }]
      : [],
  );
}

export function voiceCatalogEntry(id: string): VoiceCatalogEntry | undefined {
  const provider = knownVoiceProvider(id);
  return provider && { id, ...provider.catalog };
}

export function isVoiceProviderId(value: string): value is VoiceProviderId {
  const provider = knownVoiceProvider(value);
  return !!provider && (provider.available?.() ?? true);
}

export function createVoiceProvider(
  kind: string,
  options: VoiceProviderOptions = {},
): VoiceProvider {
  if (!isVoiceProviderId(kind))
    throw new Error(
      `Unknown voice provider "${kind}". Use ${Object.keys(voiceProviders).filter(isVoiceProviderId).join(" | ")}.`,
    );
  const definition = knownVoiceProvider(kind)!;
  const provider = definition.create(options);
  if (kind === "scripted") return provider;
  const transcribe = provider.transcribe?.bind(provider);
  if (transcribe)
    provider.transcribe = (request, context) => {
      const secret = definition.customEndpoints
        ? parseOpenAiCompatibleVoiceSecret(request.apiKey)
        : undefined;
      const endpoint = secret?.sttBaseUrl ?? secret?.baseUrl;
      const configured = options.transcriptionDestinations?.some(
        (d) =>
          d.provider === kind &&
          (endpoint
            ? endpoint.replace(/\/+$/, "") === d.endpoint?.replace(/\/+$/, "")
            : !d.endpoint),
      );
      return requireKoalaGateway(options.gateway).call(
        {
          userId: context.userId,
          spaceId: context.spaceId,
          botId: context.botId,
          provider: kind,
          model:
            secret?.sttModel ??
            definition.transcriptionModelId?.(request.model) ??
            request.model ??
            definition.transcriptionModel ??
            "",
          method: "api-key",
          purpose: "trascrizione",
          operation: "transcription",
          endpoint,
          operatorVoiceEndpoint: configured,
        },
        () => transcribe(request, context),
        (result) => result.usage,
      );
    };
  const synthesize = provider.synthesize.bind(provider);
  provider.synthesize = (request, context) => {
    const secret = definition.customEndpoints
      ? parseOpenAiCompatibleVoiceSecret(request.apiKey)
      : undefined;
    const model =
      secret?.ttsModel ??
      definition.synthesisModelId?.(request.model) ??
      definition.synthesisModel ??
      request.model ??
      (kind === "macos" ? "say" : "");
    return requireKoalaGateway(options.gateway).call(
      {
        userId: context.userId,
        spaceId: context.spaceId,
        botId: context.botId,
        provider: kind,
        model,
        operation: "synthesis",
        localProcess: kind === "macos",
        operatorVoiceEndpoint: options.synthesisDestinations?.some(
          (d) =>
            d.provider === kind &&
            d.model === model &&
            d.endpoint?.replace(/\/+$/, "") === secret?.baseUrl?.replace(/\/+$/, ""),
        ),
        method: "api-key",
        purpose: "sintesi vocale",
        endpoint: secret?.baseUrl,
      },
      () => synthesize(request, context),
      (result) => result.usage,
    );
  };
  return provider;
}

export class NoVoiceConfigured extends Error {
  readonly reason: "key" | "voice";

  constructor(reason: "key" | "voice") {
    super(
      reason === "key"
        ? "Add a voice provider key in Voice settings to turn on speaking."
        : "Pick a voice in Voice settings.",
    );
    this.reason = reason;
    this.name = "NoVoiceConfigured";
  }
}

export { isSpeechModelId, MAX_SPEAK_CHARS } from "./voice-http.js";
export const MAX_TRANSCRIBE_BYTES = 8 * 1024 * 1024;

export function voiceDeploymentModelSupported(
  provider: string,
  model: string,
  operation: "synthesize" | "transcribe" = "synthesize",
): boolean {
  const definition = knownVoiceProvider(provider);
  const fixed =
    operation === "synthesize" ? definition?.synthesisModel : definition?.transcriptionModel;
  return !!definition && (!fixed || fixed === model);
}

/** Endpoint fields must affect dispatch whenever consent uses them to identify a recipient. */
export function voiceDeploymentConnectionSupported(
  provider: string,
  connection: VoiceConnectionFields,
  options: VoiceProviderOptions = {},
): boolean {
  const definition = knownVoiceProvider(provider);
  if (!definition || (connection.sttApiKey !== undefined && !connection.sttBaseUrl)) return false;
  if (definition.customEndpoints) {
    if (!connection.baseUrl) return false;
  } else if (
    [connection.baseUrl, connection.sttBaseUrl, connection.sttApiKey].some(
      (value) => value !== undefined,
    )
  ) {
    return false;
  }
  definition.validateConnection?.(connection, options);
  return true;
}

/** Undefined requires explicit operator acceptance of manual cost reconciliation. */
export function voiceDeploymentUsageUnit(
  provider: string,
  model: string,
  operation: "synthesize" | "transcribe",
): VoiceUsage["unit"] | undefined {
  return knownVoiceProvider(provider)?.deploymentUsageUnit?.(operation, model);
}
