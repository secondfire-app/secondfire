import { createHash } from "node:crypto";
import { VoiceAccountError } from "@rakazo/adapter-kit";
import {
  assertNoClaudeSubscriptionToken,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  organizationModelConnectionIn,
  readKoalaCompanyModels,
  withKoalaModelSubject,
} from "@rakazo/db";
import { koalaPickerAdmits } from "../model-provider-policy.js";
import {
  modelProviderAllowed,
  modelProviderAllowlist,
} from "../models/model-provider-allowlist.js";
import { selectedOrganizationModelConnection } from "../models/model-roles.js";
import { ModelConnectionGoneError } from "../models/model-selection.js";
import { serializeOpenAiCompatibleVoiceSecret } from "../providers/voice/openai-compatible/openai-compatible-voice.js";
import { resolveOrganizationModelKey } from "../runs/turn/run-model.js";
import { toOAuthCredential } from "../runtime/pi/models/pi-credentials.js";
import { loadProviderOAuth } from "../runtime/pi/models/pi-oauth.js";
import { voiceOperationModel } from "./voice-factory.js";

export const KOALA_COMPANY_VOICE_REQUIRED =
  "Il servizio vocale lo configura l’azienda. Scegli la voce locale o un modello vocale aziendale concesso.";
type VoiceScope = { userId: string; spaceId: string; botId?: string };
type VoiceDeps = Parameters<typeof resolveOrganizationModelKey>[0];

export function usableVoiceSelection(row: { provider: string; koalaVoiceModel?: string | null }) {
  return row.provider === "macos" || Boolean(row.koalaVoiceModel);
}

/** Matches the digest in koala_model_resource. The picker needs no credential or secret identifiers. */
export async function companyVoiceChoices(
  prisma: Pick<PrismaClient, "organizationModelConnection">,
  scope: VoiceScope,
  provider?: string,
) {
  const rows = await readKoalaCompanyModels(
    scope,
    "list named company models available for voice",
    () =>
      prisma.organizationModelConnection.findMany({
        where: { ...organizationModelConnectionIn(scope), ...(provider ? { provider } : {}) },
        select: {
          id: true,
          label: true,
          provider: true,
          grantedModels: { select: { modelId: true } },
        },
      }),
  );
  return rows.flatMap((row) =>
    row.grantedModels.flatMap(({ modelId }) => {
      if (
        !modelProviderAllowed(modelProviderAllowlist(), row.provider) ||
        !koalaPickerAdmits(row.provider, modelId)
      )
        return [];
      if (
        !(["synthesize", "transcribe"] as const).some(
          (operation) => voiceOperationModel(row.provider, operation, modelId) === modelId,
        )
      )
        return [];
      const id = createHash("sha256")
        .update(Array.from(row.id).length + ":" + row.id + modelId)
        .digest("hex");
      return [
        {
          id,
          provider: row.provider,
          model: modelId,
          label: row.label + " · " + modelId,
          connectionId: ORGANIZATION_MODEL_CONNECTION_PREFIX + row.id,
        },
      ];
    }),
  );
}

/** A saved company voice can ring only while this person and agent still share its grant. */
export async function canRingWithVoice(
  prisma: Pick<PrismaClient, "organizationModelConnection" | "userVoiceCredential">,
  scope: VoiceScope & { botId: string },
) {
  const saved = await prisma.userVoiceCredential.findMany({
    where: {
      userId: scope.userId,
      OR: [{ provider: "macos" }, { koalaVoiceModel: { not: null } }],
    },
    select: { provider: true, koalaVoiceModel: true },
  });
  if (saved.some((row) => row.provider === "macos")) return true;
  if (!saved.length) return false;
  const choices = await companyVoiceChoices(prisma, scope);
  return choices.some(
    (choice) =>
      voiceOperationModel(choice.provider, "synthesize", choice.model) === choice.model &&
      saved.some((row) => row.provider === choice.provider && row.koalaVoiceModel === choice.id),
  );
}

export async function resolveCompanyVoice(
  deps: VoiceDeps,
  scope: VoiceScope,
  provider: string,
  choiceId: string,
  operation?: "synthesize" | "transcribe",
  signal?: AbortSignal,
) {
  const deny = () => new VoiceAccountError(undefined, KOALA_COMPANY_VOICE_REQUIRED);
  if (!/^[a-f0-9]{64}$/.test(choiceId)) throw deny();
  return withKoalaModelSubject(scope, async () => {
    const choice = (await companyVoiceChoices(deps.prisma, scope, provider)).find(
      (c) => c.id === choiceId,
    );
    if (
      !choice ||
      (operation && voiceOperationModel(provider, operation, choice.model) !== choice.model)
    )
      throw deny();
    const read = () =>
      selectedOrganizationModelConnection(
        deps.prisma,
        scope,
        choice.connectionId,
        provider,
        choice.model,
      );
    let source = await read();
    if (!source) throw deny();
    const material = await resolveOrganizationModelKey(
      deps,
      scope,
      choice.connectionId,
      provider,
      choice.model,
    ).catch((error: unknown) => {
      if (error instanceof ModelConnectionGoneError)
        throw new VoiceAccountError(undefined, error.message);
      throw error;
    });
    // Audio transports cannot enforce a chat-only retention promise or send arbitrary custom headers.
    if (material.zeroDataRetention || Object.keys(material.headers ?? {}).length) throw deny();
    let apiKey = material.apiKey;
    if (material.oauth) {
      const oauth = loadProviderOAuth(provider);
      if (!oauth) throw deny();
      const currentSource = await read();
      if (!currentSource) throw deny();
      if (
        currentSource.secretId !== source.secretId ||
        currentSource.ciphertext !== source.ciphertext
      ) {
        const current = await resolveOrganizationModelKey(
          deps,
          scope,
          choice.connectionId,
          provider,
          choice.model,
        );
        if (
          !current.oauth ||
          current.oauth.access !== material.oauth.access ||
          current.oauth.refresh !== material.oauth.refresh
        )
          throw deny();
        source = currentSource;
      }
      apiKey = (await oauth.toAuth(toOAuthCredential(material.oauth))).apiKey;
    }
    signal?.throwIfAborted();
    assertNoClaudeSubscriptionToken(apiKey ?? "");
    if (material.baseUrl) {
      apiKey = serializeOpenAiCompatibleVoiceSecret(
        {
          baseUrl: material.baseUrl,
          apiKey: apiKey ?? "",
          ttsModel: choice.model,
          sttModel: choice.model,
        },
        undefined,
        { allowPrivate: deps.mcpAllowPrivateEndpoint === true },
      );
    } else if (!apiKey) throw deny();
    const expected = source;
    const authorize = () =>
      withKoalaModelSubject(scope, async () => {
        const current = await read();
        if (
          !current ||
          current.secretId !== expected.secretId ||
          current.ciphertext !== expected.ciphertext ||
          !koalaPickerAdmits(
            provider,
            choice.model,
            [material.oauth ? "oauth" : "api-key"],
            material.baseUrl,
          )
        )
          throw deny();
      });
    await authorize();
    return { apiKey, model: choice.model, endpoint: material.baseUrl, authorize };
  });
}
