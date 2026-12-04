import { ORPCError } from "@orpc/server";
import type { AdapterContext, SecretStore } from "@rakazo/adapter-kit";
import { VoiceAccountError } from "@rakazo/adapter-kit";
import type { DefaultTranscription } from "@rakazo/adapters";
import {
  companyVoiceChoices,
  createVoiceProvider,
  isModelConnectionVoiceSecret,
  isSpeechModelId,
  isVoiceProviderId,
  KOALA_COMPANY_VOICE_REQUIRED,
  koalaGateway,
  MAX_SPEAK_CHARS,
  MAX_TRANSCRIBE_BYTES,
  modelConnectionVoiceSecret,
  NoVoiceConfigured,
  OPENAI_COMPATIBLE_VOICE_PROVIDER_ID,
  openAiCompatibleVoiceServer,
  resolveCompanyVoice,
  serializeOpenAiCompatibleVoiceSecret,
  usableVoiceSelection,
  VoiceProviderUnavailableError,
  voiceCatalogEntry,
  voiceOperationModel,
} from "@rakazo/adapters";
import type { Actor, SettingsScope, VoiceCredential, VoiceStatus } from "@rakazo/contracts";
import {
  AI_CONSENT_REQUIRED,
  ConnectionSetupError,
  MIN_VOICE_API_KEY_LENGTH,
  SettingsScopeSchema,
} from "@rakazo/contracts";
import { ClientError, speakable, toUtterances } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  deleteUnreferencedCredentialSecret,
  findDefaultVoiceCredential,
  findVoiceCredential,
  findVoicePreference,
  IsolationError,
  lockSpaceSettings,
  newestVoiceCredentialOrder,
  Prisma,
  remainingSpeechAllowance,
  runAsSystemInTransaction,
  runAsTenant,
  selectVoicePreference,
  voicePreferenceTarget,
  withTransactionRetry,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { markExpectedFailure } from "@rakazo/logging/hono";
import type { Context, Hono } from "hono";
import type { isTrustedOrigin } from "../auth/trusted-origins.js";
import { transcribeDefault } from "../default-transcription.js";
import { readBoundedBody } from "../http/http-body.js";
import { crossSiteCookieRequest } from "../http/rpc-route.js";
import { hasCredentialVoiceConsent } from "../voice/credential-consent.js";
import type { DeploymentVoice } from "../voice/deployment-config.js";
import { hasDeploymentVoiceConsent } from "../voice/deployment-consent.js";
import {
  decodeAudioBase64,
  optionalString,
  parseVoiceRequestBody,
} from "../voice/http-audio-input.js";
import { voiceHttpError } from "../voice/http-errors.js";
import { TRANSCRIBE, withSpeechCost } from "../voice/operator-cost.js";
import type { SpeechSummarizer } from "./speech-summary.js";
import {
  resolveCompanyVoiceForSettings,
  saveCompanySpeechPreference,
  voiceModelDeps,
} from "./voice-model-connection.js";

export { voiceCredentialServer } from "./voice-model-connection.js";

export interface VoiceDeps {
  prisma: PrismaClient;
  secrets: SecretStore;
  /** The instance flag (`MCP_ALLOW_PRIVATE_ENDPOINT`). */
  env?: {
    mcpAllowPrivateEndpoint?: boolean;
    adminEmails?: string[];
    deploymentVoice?: DeploymentVoice;
    defaultTranscription?: DefaultTranscription;
  };
  /** Set only when `VOICE_SUMMARY_MIN_CHARS` turns spoken summaries on. */
  speechSummary?: { summarize: SpeechSummarizer; minChars: number };
}

/** A self-hosted speech server on a private address is limited like model endpoints. */
async function voiceMayUsePrivateEndpoint(deps: VoiceDeps, provider: string) {
  return (
    provider === OPENAI_COMPATIBLE_VOICE_PROVIDER_ID && deps.env?.mcpAllowPrivateEndpoint === true
  );
}

/** The voice adapter for a credential, with the caller's private-endpoint decision. */
export async function voiceProviderFor(
  deps: VoiceDeps,
  provider: string,
  companyVoice?: { model: string; endpoint?: string; authorize: () => Promise<void> },
) {
  const deployment = deps.env?.deploymentVoice;
  const local = deps.env?.defaultTranscription;
  return createVoiceProvider(provider, {
    gateway: koalaGateway(deps.prisma),
    companyVoice,
    synthesisDestinations: [
      ...(deployment
        ? [
            {
              provider: deployment.provider,
              model: deployment.pricing.synthesize.model,
              endpoint: deployment.connection.baseUrl,
            },
          ]
        : []),
    ],
    transcriptionDestinations: [
      ...(local ? [{ provider: "openai-compatible", endpoint: local.baseUrl }] : []),
      ...(deployment
        ? [
            {
              provider: deployment.provider,
              endpoint: deployment.connection.sttBaseUrl ?? deployment.connection.baseUrl,
            },
          ]
        : []),
    ],
    allowPrivateEndpoint: await voiceMayUsePrivateEndpoint(deps, provider),
  });
}

const SPEAK_TIMEOUT_MS = 60_000;
export const MAX_SPEAK_REQUEST_BYTES = 16 * 1024;
export const MAX_TRANSCRIBE_REQUEST_BYTES = 4 * Math.ceil(MAX_TRANSCRIBE_BYTES / 3) + 1024;

export function voiceContext(
  actor: Pick<Actor, "userId" | "spaceId">,
  signal?: AbortSignal,
): AdapterContext {
  return {
    operationId: "voice",
    traceId: "voice",
    spaceId: actor.spaceId,
    userId: actor.userId,
    signal: signal ?? new AbortController().signal,
  };
}

export function catalogEntry(provider: string) {
  return voiceCatalogEntry(provider);
}

export function toVoiceStatus(
  cred: { provider: string; voiceId: string } | null,
  defaultTranscription?: DefaultTranscription,
): VoiceStatus {
  const entry = cred ? catalogEntry(cred.provider) : undefined;
  return {
    configured: Boolean(cred),
    ready: Boolean(cred?.voiceId),
    transcribe: Boolean(entry?.transcribe && cred),
    ...(defaultTranscription ? { dictationTranscribe: true } : {}),
    provider: cred?.provider ?? null,
    voiceId: cred?.voiceId ?? "",
  };
}

export function toVoiceCredential(row: {
  id: string;
  provider: string;
  isDefault: boolean;
  voiceId: string;
  speechModel?: string | null;
  server?: ReturnType<typeof openAiCompatibleVoiceServer>;
  /** False when the connection uses the account's model connection instead of a key. */
  hasKey?: boolean;
  modelCredentialId?: string;
}): VoiceCredential {
  const entry = catalogEntry(row.provider);
  return {
    id: row.id,
    provider: row.provider,
    ...(entry ? { providerName: entry.name } : {}),
    hasKey: row.hasKey ?? true,
    ...(row.modelCredentialId ? { modelCredentialId: row.modelCredentialId } : {}),
    isDefault: row.isDefault,
    voiceId: row.voiceId,
    speechModel: row.speechModel ?? "",
    transcribe: Boolean(entry?.transcribe),
    endpoint: row.server?.endpoint ?? "",
    sttEndpoint: row.server?.sttEndpoint ?? "",
    ttsModel: row.server?.ttsModel ?? "",
    sttModel: row.server?.sttModel ?? "",
    ...(row.server?.transcriptionVocabulary
      ? { transcriptionVocabulary: row.server.transcriptionVocabulary }
      : {}),
  };
}

/**
 * Another server or speech model has its own voices, so saved voice choices cannot carry
 * over. Only self-hosted connections can change either while keeping the credential.
 */
export function voiceChoicesChanged(previousPlaintext: string | undefined, plaintext: string) {
  const previous = previousPlaintext ? openAiCompatibleVoiceServer(previousPlaintext) : undefined;
  if (!previous) return false;
  const next = openAiCompatibleVoiceServer(plaintext);
  return previous.endpoint !== next?.endpoint || previous.ttsModel !== next?.ttsModel;
}

/**
 * The secret to store. Hosted providers keep the bare key, or a marker to use the account's
 * model connection when the provider can and no key was given; a self-hosted server stores
 * its base URL, optional key, and model ids, validated like model connections.
 */
export function voiceCredentialPlaintext(input: {
  provider: string;
  plaintext: string;
  baseUrl?: string;
  sttBaseUrl?: string;
  sttApiKey?: string;
  ttsModel?: string;
  sttModel?: string;
  transcriptionVocabulary?: string;
  /** The stored secret for this provider; blank fields keep its key and models. */
  previousPlaintext?: string;
  allowPrivateEndpoint?: boolean;
  /** With no key, the account's model connection to use; omitted uses the preferred one. */
  modelCredentialId?: string;
}): string {
  if (voiceCatalogEntry(input.provider)?.keyless) {
    // The credential row is what selects the provider; it has no key to keep.
    return input.provider;
  }
  if (input.provider !== OPENAI_COMPATIBLE_VOICE_PROVIDER_ID) {
    const key = input.plaintext.trim();
    if (!key && voiceCatalogEntry(input.provider)?.modelConnection) {
      return modelConnectionVoiceSecret(input.modelCredentialId);
    }
    if (key.length < MIN_VOICE_API_KEY_LENGTH) {
      throw new ORPCError("BAD_REQUEST", { message: "Enter an API key." });
    }
    return input.plaintext;
  }
  try {
    return serializeOpenAiCompatibleVoiceSecret(
      {
        baseUrl: input.baseUrl ?? "",
        sttBaseUrl: input.sttBaseUrl,
        apiKey: input.plaintext,
        sttApiKey: input.sttApiKey,
        ttsModel: input.ttsModel,
        sttModel: input.sttModel,
        transcriptionVocabulary: input.transcriptionVocabulary,
      },
      input.previousPlaintext,
      { allowPrivate: input.allowPrivateEndpoint },
    );
  } catch (error) {
    if (error instanceof ConnectionSetupError) throw new ClientError("BAD_REQUEST", error.message);
    throw error;
  }
}

/** Empty clears the speech model override. Anything else must be a header-safe model id. */
export function speechModelValue(speechModel: string): string | null {
  const trimmed = speechModel.trim();
  if (!trimmed) return null;
  if (!isSpeechModelId(trimmed)) {
    throw new ORPCError("BAD_REQUEST", { message: "That speech model id is not valid." });
  }
  return trimmed;
}

/** A configured service is available only after the operator grants an unexpired allowance. */
export async function includedVoice(
  deps: VoiceDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
  scope?: SettingsScope,
) {
  const deployment = deps.env?.deploymentVoice;
  if (!deployment) return undefined;
  const target = await voicePreferenceTarget(deps.prisma, actor, scope);
  if (target.scope !== "account") return undefined;
  const remaining = await remainingSpeechAllowance(deps.prisma, actor.userId);
  const affords = (micros: number) => remaining >= BigInt(micros);
  return {
    deployment,
    synthesize: affords(deployment.pricing.synthesize.maxRequestMicros),
    transcribe:
      Boolean(catalogEntry(deployment.provider)?.transcribe) &&
      affords(deployment.pricing.transcribe.maxRequestMicros),
  };
}

/** Status must not decrypt a user's saved connection just to advertise capabilities. */
export async function effectiveVoiceStatus(deps: VoiceDeps, actor: Actor, scope?: SettingsScope) {
  const cred = await findDefaultVoiceCredential(deps.prisma, actor, scope);
  if (cred && usableVoiceSelection(cred)) {
    if (cred.provider === "macos") return toVoiceStatus(cred, deps.env?.defaultTranscription);
    const choice = (await companyVoiceChoices(deps.prisma, actor, cred.provider)).find(
      (c) => c.id === cred.koalaVoiceModel,
    );
    if (choice)
      return {
        ...toVoiceStatus(cred, deps.env?.defaultTranscription),
        ready:
          Boolean(cred.voiceId) &&
          voiceOperationModel(cred.provider, "synthesize", choice.model) === choice.model,
        transcribe: voiceOperationModel(cred.provider, "transcribe", choice.model) === choice.model,
      };
  }
  const included = await includedVoice(deps, actor, scope);
  if (!included || (!included.synthesize && !included.transcribe))
    return toVoiceStatus(null, deps.env?.defaultTranscription);
  const status = toVoiceStatus({
    provider: included.deployment.provider,
    voiceId: included.deployment.voiceId,
  });
  return {
    ...status,
    ...(deps.env?.defaultTranscription ? { dictationTranscribe: true } : {}),
    ready: status.ready && included.synthesize,
    transcribe: status.transcribe && included.transcribe,
  };
}

export async function loadDefaultVoiceCredential(
  deps: VoiceDeps,
  actor: Pick<Actor, "userId" | "spaceId"> & { botId?: string },
  scope?: SettingsScope,
  signal?: AbortSignal,
  operation: "synthesize" | "transcribe" = "synthesize",
) {
  return loadVoiceCredential(deps, actor, undefined, scope, signal, operation);
}

/** Keep refresh failures and linked-connection refusals safe for display. */
export async function withVoiceConnection<T>(
  provider: string,
  linked: boolean,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const outage = voiceOutage(error);
    if (outage) {
      getLogger().warn("voice provider unavailable", {
        provider,
        reason: outage.cause instanceof Error ? outage.cause.name : "server error",
      });
      markExpectedFailure();
      throw outage;
    }
    if (!linked) throw error;
    const name = voiceCatalogEntry(provider)?.name ?? provider;
    if (error instanceof VoiceAccountError) {
      if (error.code === "VOICE_KEY_REJECTED") {
        throw new VoiceAccountError(
          error.code,
          `Il servizio ${name} ha rifiutato il modello vocale. Chiedi all’azienda di verificarlo.`,
        );
      }
      throw error;
    }
    getLogger().warn("voice could not use the model connection", {
      provider,
      reason: error instanceof Error ? error.name : "unknown",
    });
    throw new VoiceAccountError(
      undefined,
      `Il modello vocale aziendale di ${name} non è disponibile.`,
    );
  }
}

/** A provider outage or a request it left unanswered past its deadline, as one error to wait out. */
function voiceOutage(error: unknown): VoiceProviderUnavailableError | undefined {
  if (error instanceof VoiceProviderUnavailableError) return error;
  if (error instanceof Error && error.name === "TimeoutError")
    return new VoiceProviderUnavailableError(undefined, { cause: error });
  return undefined;
}

/** The connection and the bearer its provider takes, read from a model connection if linked. */
export async function loadVoiceCredential(
  deps: VoiceDeps,
  actor: Pick<Actor, "userId" | "spaceId"> & { botId?: string },
  provider?: string,
  scope?: SettingsScope,
  signal?: AbortSignal,
  operation: "synthesize" | "transcribe" = "synthesize",
) {
  const cred = provider
    ? await findVoiceCredential(deps.prisma, actor, provider, scope)
    : await findDefaultVoiceCredential(deps.prisma, actor, scope);
  if (!cred || !usableVoiceSelection(cred)) {
    if (cred && provider) throw new VoiceAccountError(undefined, KOALA_COMPANY_VOICE_REQUIRED);
    // Named connections never fall back to operator funding.
    if (provider) return null;
    const included = await includedVoice(deps, actor, scope);
    const deployment = included?.[operation] ? included.deployment : undefined;
    if (!deployment) return null;
    const apiKey = voiceCredentialPlaintext({
      provider: deployment.provider,
      ...deployment.connection,
      allowPrivateEndpoint: deps.env?.mcpAllowPrivateEndpoint,
    });
    if (isModelConnectionVoiceSecret(apiKey))
      throw new Error("Deployment voice requires a server-owned connection");
    return {
      cred: {
        provider: deployment.provider,
        voiceId: deployment.voiceId,
        speechModel: deployment.pricing.synthesize.model,
      },
      apiKey,
      companyVoice: undefined,
      linked: false,
      deployment: true,
    };
  }
  if (!cred.koalaVoiceModel)
    return { cred, apiKey: "macos", linked: false, deployment: false, companyVoice: undefined };
  const companyVoice = await withVoiceConnection(cred.provider, true, () =>
    resolveCompanyVoice(
      voiceModelDeps(deps),
      actor,
      cred.provider,
      cred.koalaVoiceModel!,
      operation,
      signal,
    ),
  );
  return {
    cred: { ...cred, speechModel: companyVoice.model },
    apiKey: companyVoice.apiKey,
    linked: true,
    deployment: false,
    companyVoice,
  };
}

export async function resolveVoiceTarget(
  deps: VoiceDeps,
  actor: Actor,
  input: { botId?: string; voiceId?: string; scope?: SettingsScope; signal?: AbortSignal },
) {
  let botVoiceId: string | null = null;
  if (input.botId) {
    if (input.botId.includes("\u0000")) throw new IsolationError();
    const bot = await deps.prisma.bot.findFirst({
      where: { id: input.botId, spaceId: actor.spaceId },
      select: { voiceId: true },
    });
    if (!bot) throw new IsolationError();
    botVoiceId = bot.voiceId;
  }
  const loaded = await loadVoiceCredential(
    deps,
    { ...actor, botId: input.botId },
    undefined,
    input.scope,
    input.signal,
  );
  if (!loaded) throw new NoVoiceConfigured("key");
  const voiceId = input.voiceId || botVoiceId || loaded.cred.voiceId;
  if (!voiceId) throw new NoVoiceConfigured("voice");
  return { ...loaded, voiceId };
}

export async function persistVoiceCredential(
  deps: VoiceDeps,
  actor: Actor,
  input: {
    provider: string;
    plaintext: string;
    /** With no key, the account's model connection to use. */
    modelCredentialId?: string;
    voiceId?: string;
    speechModel?: string;
    baseUrl?: string;
    sttBaseUrl?: string;
    sttApiKey?: string;
    ttsModel?: string;
    sttModel?: string;
    transcriptionVocabulary?: string;
    /** Which copy the connection becomes the default voice in; omitted is what applies. */
    scope?: SettingsScope;
    signal?: AbortSignal;
  },
): Promise<VoiceCredential> {
  if (!isVoiceProviderId(input.provider)) {
    throw new ORPCError("BAD_REQUEST", { message: "Unknown voice provider." });
  }
  const local = input.provider === "macos";
  if (
    [
      input.plaintext,
      input.baseUrl,
      input.sttBaseUrl,
      input.sttApiKey,
      input.ttsModel,
      input.sttModel,
      input.transcriptionVocabulary,
    ].some((value) => value?.trim()) ||
    (local ? Boolean(input.modelCredentialId) : !input.modelCredentialId)
  ) {
    throw new ORPCError("FORBIDDEN", { message: KOALA_COMPANY_VOICE_REQUIRED });
  }
  const company = local
    ? undefined
    : await resolveCompanyVoiceForSettings(
        voiceModelDeps(deps),
        actor,
        input.provider,
        input.modelCredentialId!,
        input.signal,
      );
  if (input.speechModel && input.speechModel !== company?.model)
    throw new ORPCError("FORBIDDEN", { message: KOALA_COMPANY_VOICE_REQUIRED });
  const plaintext = local ? "macos" : modelConnectionVoiceSecret(input.modelCredentialId);
  let voiceId = input.voiceId?.trim() ?? "";
  let compatibleVoices: string[] | undefined;
  if (
    (!voiceId || input.provider === OPENAI_COMPATIBLE_VOICE_PROVIDER_ID) &&
    (!company || voiceOperationModel(input.provider, "synthesize", company.model) === company.model)
  ) {
    const provider = await voiceProviderFor(deps, input.provider, company);
    await company?.authorize();
    const voices = await withVoiceConnection(input.provider, Boolean(company), () =>
      provider.listVoices(company?.apiKey ?? "macos", voiceContext(actor, input.signal), {
        model: company?.model,
      }),
    );
    if (input.provider === OPENAI_COMPATIBLE_VOICE_PROVIDER_ID)
      compatibleVoices = voices.map((voice) => voice.id);
    if (!voiceId || (compatibleVoices && !compatibleVoices.includes(voiceId)))
      voiceId = voices[0]?.id ?? "";
  }
  await company?.authorize();
  const stored = await deps.secrets.put(plaintext, voiceContext(actor, input.signal));
  const cred = await withTransactionRetry(() =>
    deps.prisma.$transaction(
      async (tx) => {
        const existing = await tx.userVoiceCredential.findFirst({
          where: {
            userId: actor.userId,
            provider: input.provider,
            koalaVoiceModel: input.modelCredentialId ?? null,
          },
          orderBy: newestVoiceCredentialOrder,
        });
        const secret = await tx.secret.create({
          data: {
            id: stored.id,
            userId: actor.userId,
            spaceId: null,
            kind: "voice",
            ciphertext: stored.ciphertext,
          },
        });
        const credential = !existing
          ? await tx.userVoiceCredential.create({
              data: {
                userId: actor.userId,
                provider: input.provider,
                secretId: secret.id,
                koalaVoiceModel: input.modelCredentialId ?? null,
              },
            })
          : await tx.userVoiceCredential.update({
              where: { id: existing.id },
              data: { secretId: secret.id, koalaVoiceModel: input.modelCredentialId ?? null },
            });
        await lockSpaceSettings(tx, actor);
        const target = await voicePreferenceTarget(tx, actor, input.scope);
        const previousPreference = existing
          ? await findVoicePreference(tx, target, existing.id)
          : null;
        const selectedVoiceId =
          voiceId ||
          (!compatibleVoices && existing?.koalaVoiceModel === (input.modelCredentialId ?? null)
            ? previousPreference?.voiceId
            : "") ||
          "";
        const speechModel = company?.model ?? null;
        await selectVoicePreference(tx, target, credential.id, selectedVoiceId, speechModel);
        if (existing && compatibleVoices) {
          // A replacement server may no longer serve the saved voices. Only preferences of
          // this person that already use this exact company grant can follow its new list.
          const stale = {
            userId: actor.userId,
            credentialId: existing.id,
            voiceId: { notIn: compatibleVoices },
          };
          if (target.scope === "space") {
            await tx.userVoicePreference.updateMany({ where: stale, data: { voiceId } });
          }
          await runAsSystemInTransaction(
            tx,
            "refresh existing voices for the same company model",
            () =>
              tx.spaceVoicePreference.updateMany({
                where: {
                  ...stale,
                  spaceMember: { settingOverrides: { some: { setting: "voice" } } },
                  ...(target.scope === "space" ? { spaceId: { not: actor.spaceId } } : {}),
                },
                data: { voiceId },
              }),
          );
        }
        if (existing) {
          await deleteUnreferencedCredentialSecret(tx, {
            credentialKind: "voice",
            credentialId: existing.id,
            secretId: existing.secretId,
          });
        }
        return {
          ...credential,
          isDefault: true,
          voiceId: selectedVoiceId,
          speechModel: speechModel ?? "",
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
  return toVoiceCredential({ ...cred, hasKey: false, modelCredentialId: input.modelCredentialId });
}

export async function disconnectVoiceCredential(
  deps: VoiceDeps,
  actor: Actor,
  input: { provider: string },
): Promise<{ ok: true }> {
  const provider = input.provider.trim();
  if (!provider) {
    throw new ORPCError("BAD_REQUEST", { message: "Unknown voice provider." });
  }
  await withTransactionRetry(() =>
    deps.prisma.$transaction(
      async (tx) => {
        const existing = await tx.userVoiceCredential.findMany({
          where: { userId: actor.userId, provider },
        });
        if (existing.length === 0) return;
        const ids = existing.map((row) => row.id);
        const removed = { userId: actor.userId, credentialId: { in: ids } };
        await tx.userVoicePreference.deleteMany({ where: removed });
        await tx.spaceVoicePreference.deleteMany({ where: removed });
        await tx.userVoiceCredential.deleteMany({
          where: { userId: actor.userId, id: { in: ids } },
        });
        for (const row of existing) {
          await deleteUnreferencedCredentialSecret(tx, {
            credentialKind: "voice",
            credentialId: row.id,
            secretId: row.secretId,
          });
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
  return { ok: true as const };
}

export async function updateVoiceSpeechModel(
  deps: VoiceDeps,
  actor: Actor,
  input: { provider: string; speechModel: string; scope?: SettingsScope; signal?: AbortSignal },
): Promise<VoiceCredential> {
  const entry = voiceCatalogEntry(input.provider);
  if (!entry?.speechModel)
    throw new ORPCError("BAD_REQUEST", {
      message: "Questo servizio vocale non consente di scegliere il modello.",
    });
  const model = input.speechModel.trim();
  const loaded = await loadVoiceCredential(deps, actor, input.provider, input.scope, input.signal);
  if (
    !loaded?.companyVoice ||
    loaded.companyVoice.model !== model ||
    !("id" in loaded.cred) ||
    !loaded.cred.koalaVoiceModel
  )
    throw new ORPCError("FORBIDDEN", { message: KOALA_COMPANY_VOICE_REQUIRED });
  const company = loaded.companyVoice;
  await company.authorize();
  const provider = entry.speechModels
    ? await voiceProviderFor(deps, input.provider, company)
    : undefined;
  const voices = provider
    ? await provider
        .listVoices(company.apiKey, voiceContext(actor, input.signal), { model })
        .catch(() => {
          getLogger().warn("voice catalog unavailable when saving a granted model", {
            provider: input.provider,
          });
          return undefined;
        })
    : undefined;
  await company.authorize();
  const saved = await saveCompanySpeechPreference(
    deps.prisma,
    actor,
    input.scope,
    loaded.cred.id,
    loaded.cred.koalaVoiceModel,
    model,
    voices,
  );
  return toVoiceCredential({
    ...loaded.cred,
    ...saved,
    hasKey: false,
    modelCredentialId: loaded.cred.koalaVoiceModel,
  });
}

export async function prepareVoice(
  deps: VoiceDeps,
  actor: Actor,
  input: {
    text: string;
    voiceId?: string;
    botId?: string;
    scope?: SettingsScope;
    signal?: AbortSignal;
  },
) {
  try {
    await resolveVoiceTarget(deps, actor, input);
  } catch (error) {
    if (error instanceof NoVoiceConfigured) {
      return { ready: false, utterances: [] as string[] };
    }
    throw error;
  }
  return { ready: true, utterances: await spokenUtterances(deps, actor, input) };
}

async function spokenUtterances(
  deps: VoiceDeps,
  actor: Actor,
  input: { text: string; botId?: string; signal?: AbortSignal },
): Promise<string[]> {
  const full = toUtterances(input.text);
  const summary = deps.speechSummary;
  if (!input.botId || !summary) return full;
  if (speakable(input.text).length <= summary.minChars) return full;
  const spoken = await summary.summarize(actor, input.botId, input.text, input.signal);
  const utterances = spoken ? toUtterances(spoken) : [];
  return utterances.length > 0 ? utterances : full;
}

export async function synthesizeVoice(
  deps: VoiceDeps,
  actor: Actor,
  input: {
    text: string;
    voiceId?: string;
    botId?: string;
    scope?: SettingsScope;
    callId?: string;
    signal?: AbortSignal;
  },
) {
  input.signal?.throwIfAborted();
  const target = await resolveVoiceTarget(deps, actor, input);
  const text = input.text.trim();
  if (!text) throw new ORPCError("BAD_REQUEST", { message: "Nothing to speak." });
  if (text.length > MAX_SPEAK_CHARS) {
    throw new ORPCError("BAD_REQUEST", { message: "That utterance is too long to speak." });
  }
  if (
    !target.deployment &&
    !(await hasCredentialVoiceConsent(
      deps.prisma,
      actor,
      target.cred.provider,
      target.apiKey,
      "synthesize",
    ))
  ) {
    throw new ClientError("FORBIDDEN", AI_CONSENT_REQUIRED, "AI_CONSENT_REQUIRED");
  }
  const provider = await voiceProviderFor(deps, target.cred.provider, target.companyVoice);
  const speech = { operation: "synthesize" as const, text };
  return withSpeechCost(deps, { ...actor, callId: input.callId }, target, speech, () =>
    withVoiceConnection(target.cred.provider, target.linked, () =>
      provider.synthesize(
        {
          text,
          voiceId: target.voiceId,
          apiKey: target.apiKey,
          model: target.cred.speechModel || undefined,
          signal: input.signal,
        },
        { ...voiceContext(actor, input.signal), botId: input.botId },
      ),
    ),
  );
}

export async function transcribeVoice(
  deps: VoiceDeps,
  actor: Actor,
  input: {
    audio: Uint8Array;
    mimeType: string;
    language?: string;
    purpose?: "call";
    botId?: string;
    callId?: string;
    signal?: AbortSignal;
  },
) {
  input.signal?.throwIfAborted();
  const loaded = await loadDefaultVoiceCredential(
    deps,
    { ...actor, botId: input.botId },
    undefined,
    input.signal,
    "transcribe",
  );
  const fallback = await transcribeDefault(deps, actor, input, loaded);
  if (fallback) return fallback;
  if (!loaded) throw new NoVoiceConfigured("key");
  if (
    !loaded.deployment &&
    !(await hasCredentialVoiceConsent(deps.prisma, actor, loaded.cred.provider, loaded.apiKey))
  ) {
    throw new ClientError("FORBIDDEN", AI_CONSENT_REQUIRED, "AI_CONSENT_REQUIRED");
  }
  const provider = await voiceProviderFor(deps, loaded.cred.provider, loaded.companyVoice);
  if (!provider.transcribe) {
    throw new ORPCError("BAD_REQUEST", {
      message: "This voice provider does not transcribe audio. Use on-device dictation instead.",
    });
  }
  if (input.audio.byteLength === 0 || input.audio.byteLength > MAX_TRANSCRIBE_BYTES) {
    throw new ORPCError("BAD_REQUEST", { message: "That recording is empty or too large." });
  }
  return withSpeechCost(deps, { ...actor, callId: input.callId }, loaded, TRANSCRIBE, () =>
    withVoiceConnection(loaded.cred.provider, loaded.linked, () =>
      provider.transcribe!(
        {
          audio: input.audio,
          model: loaded.deployment
            ? deps.env?.deploymentVoice?.pricing.transcribe.model
            : loaded.companyVoice?.model,
          mimeType: input.mimeType || "audio/webm",
          language: input.language,
          apiKey: loaded.apiKey,
          signal: input.signal,
        },
        { ...voiceContext(actor, input.signal), botId: input.botId },
      ),
    ),
  );
}

/**
 * Transcribes inbound messaging audio (for example a Telegram voice note) with
 * the bot owner's default voice connection, as the app's dictation does. Null
 * when no provider can transcribe or the audio is too large; the caller treats
 * a throw the same way, so the file is delivered without a transcript.
 */
export async function transcribeInboundVoice(
  deps: VoiceDeps,
  owner: Pick<Actor, "userId" | "spaceId"> & { botId?: string },
  input: { audio: Uint8Array; mimeType: string; signal?: AbortSignal },
): Promise<string | null> {
  if (input.audio.byteLength > MAX_TRANSCRIBE_BYTES) return null;
  const loaded = await loadDefaultVoiceCredential(
    deps,
    owner,
    undefined,
    input.signal,
    "transcribe",
  );
  if (!loaded) return null;
  if (loaded.deployment) {
    const deployment = deps.env?.deploymentVoice;
    if (
      !deployment ||
      !(await hasDeploymentVoiceConsent(deps.prisma, owner, deployment, {
        synthesize: false,
        transcribe: true,
      }))
    )
      return null;
  } else if (
    !(await hasCredentialVoiceConsent(deps.prisma, owner, loaded.cred.provider, loaded.apiKey))
  ) {
    return null;
  }
  const provider = await voiceProviderFor(deps, loaded.cred.provider, loaded.companyVoice);
  if (!provider.transcribe) return null;
  const { text } = await withSpeechCost(deps, owner, loaded, TRANSCRIBE, () =>
    withVoiceConnection(loaded.cred.provider, loaded.linked, () =>
      provider.transcribe!(
        {
          audio: input.audio,
          model: loaded.deployment
            ? deps.env?.deploymentVoice?.pricing.transcribe.model
            : loaded.companyVoice?.model,
          mimeType: input.mimeType,
          apiKey: loaded.apiKey,
          signal: input.signal,
        },
        { ...voiceContext(owner, input.signal), botId: owner.botId },
      ),
    ),
  );
  return text;
}

export function mountVoiceHttpRoutes(
  app: Hono,
  deps: VoiceDeps,
  authenticate: (c: Context) => Promise<Actor | null>,
  env: Parameters<typeof isTrustedOrigin>[1],
) {
  app.use("/api/voice/*", async (c, next) => {
    if (crossSiteCookieRequest(c.req.raw, env)) {
      return c.json({ error: "Request origin is not allowed." }, 403);
    }
    return next();
  });

  app.post("/api/voice/speak", async (c) => {
    const actor = await authenticate(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const raw = await readBoundedBody(c.req.raw, MAX_SPEAK_REQUEST_BYTES);
    if (raw === null) return c.json({ error: "Request body is too large." }, 413);
    const body = parseVoiceRequestBody(raw);
    try {
      const clip = await runAsTenant(actor, () =>
        synthesizeVoice(deps, actor, {
          text: String((body as { text?: unknown }).text ?? ""),
          callId: optionalString(body.callId)?.slice(0, 200),
          voiceId: optionalString((body as { voiceId?: unknown }).voiceId),
          botId: optionalString((body as { botId?: unknown }).botId),
          scope: SettingsScopeSchema.safeParse((body as { scope?: unknown }).scope).data,
          signal: AbortSignal.any(
            [c.req.raw.signal, AbortSignal.timeout(SPEAK_TIMEOUT_MS)].filter(
              Boolean,
            ) as AbortSignal[],
          ),
        }),
      );
      // Copy into a fresh ArrayBuffer-backed view: DOM-lib BodyInit rejects
      // Uint8Array<ArrayBufferLike> since TS 5.7.
      return new Response(new Uint8Array(clip.bytes), {
        headers: {
          "content-type": clip.mimeType,
          "cache-control": "no-store",
          // Set only when the provider spoke with a voice other than the one asked for.
          ...(clip.voiceId ? { "x-voice-id": clip.voiceId } : {}),
        },
      });
    } catch (error) {
      return voiceHttpError(c, error);
    }
  });

  app.post("/api/voice/transcribe", async (c) => {
    const actor = await authenticate(c);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const raw = await readBoundedBody(c.req.raw, MAX_TRANSCRIBE_REQUEST_BYTES);
    if (raw === null) return c.json({ error: "Request body is too large." }, 413);
    const body = parseVoiceRequestBody(raw);
    const audioBase64 = String((body as { audioBase64?: unknown }).audioBase64 ?? "");
    const language = optionalString((body as { language?: unknown }).language);
    try {
      const audio = decodeAudioBase64(audioBase64);
      const result = await runAsTenant(actor, () =>
        transcribeVoice(deps, actor, {
          audio,
          mimeType: String((body as { mimeType?: unknown }).mimeType ?? "audio/webm"),
          language,
          purpose: body.purpose === "call" ? "call" : undefined,
          callId: optionalString(body.callId)?.slice(0, 200),
          signal: c.req.raw.signal,
        }),
      );
      // A silent or unusable clip reaches the client as no words, with no error to report.
      if (!result.text.trim())
        getLogger().info("voice transcript empty", { bytes: audio.byteLength });
      return c.json({ text: result.text });
    } catch (error) {
      if (c.req.raw.signal.aborted) return new Response(null, { status: 499 });
      return voiceHttpError(c, error);
    }
  });
}
