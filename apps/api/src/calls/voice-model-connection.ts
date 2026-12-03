import { SecretStoreUnavailableError, VoiceAccountError } from "@rakazo/adapter-kit";
import {
  companyVoiceChoices,
  listVoiceCatalog,
  OPENAI_COMPATIBLE_VOICE_PROVIDER_ID,
  openAiCompatibleVoiceServer,
  parseModelConnectionVoiceSecret,
  resolveCompanyVoice,
  voiceCatalogEntry,
} from "@rakazo/adapters";
import type { Actor, SettingsScope, VoiceCatalogEntry } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  findVoicePreference,
  isDatabaseUnavailable,
  lockSpaceSettings,
  Prisma,
  saveVoicePreference,
  voicePreferenceTarget,
  withTransactionRetry,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { VoiceDeps } from "./voice.js";

/** Only local speech and individually granted company models can be selected in this office. */
export async function accountVoiceCatalog(
  deps: VoiceDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
): Promise<VoiceCatalogEntry[]> {
  const choices = await companyVoiceChoices(deps.prisma, actor);
  return listVoiceCatalog({ allowPrivateEndpoint: deps.env?.mcpAllowPrivateEndpoint }).flatMap(
    (entry) => {
      if (entry.id === "macos") return [entry];
      const modelConnections = choices
        .filter((c) => c.provider === entry.id)
        .map(({ id, label }) => ({ id, label }));
      return modelConnections.length
        ? [
            {
              ...entry,
              speechModels: false,
              speechModel: false,
              keyless: false,
              modelConnection: true,
              modelConnections,
            },
          ]
        : [];
    },
  );
}

/** Historical personal references do not reveal a connection identifier. */
export async function voiceCredentialLink(
  _deps: VoiceDeps,
  _actor: Pick<Actor, "userId">,
  row: { provider: string; secretId: string; koalaVoiceModel?: string | null },
) {
  return {
    hasKey: false,
    ...(row.koalaVoiceModel ? { modelCredentialId: row.koalaVoiceModel } : {}),
  };
}

export function voiceLinkOf(plaintext: string): { hasKey: boolean; modelCredentialId?: string } {
  const link = parseModelConnectionVoiceSecret(plaintext);
  return link ? { hasKey: false, modelCredentialId: link.credentialId } : { hasKey: true };
}

/** Configuration failures may contain provider payloads. Storage failures retain their retry semantics. */
export async function resolveCompanyVoiceForSettings(
  deps: Parameters<typeof resolveCompanyVoice>[0],
  actor: Actor,
  provider: string,
  modelCredentialId: string,
  signal?: AbortSignal,
) {
  try {
    return await resolveCompanyVoice(deps, actor, provider, modelCredentialId, undefined, signal);
  } catch (error) {
    if (signal?.aborted || isDatabaseUnavailable(error) || error instanceof VoiceAccountError)
      throw error;
    if (error instanceof SecretStoreUnavailableError) {
      throw new ClientError(
        "SERVICE_UNAVAILABLE",
        "Il deposito delle chiavi è temporaneamente indisponibile. Riprova.",
        undefined,
        { cause: error },
      );
    }
    getLogger().warn("voice could not use the company model connection", {
      provider,
      reason: error instanceof Error ? error.name : "unknown",
    });
    const name = voiceCatalogEntry(provider)?.name ?? provider;
    throw new ClientError(
      "BAD_REQUEST",
      `Il modello vocale aziendale di ${name} non è disponibile. Riprova.`,
    );
  }
}

/** Update only the selected grant's preference in the requested copy. A model change needs its own grant. */
export function saveCompanySpeechPreference(
  prisma: PrismaClient,
  actor: Actor,
  scope: SettingsScope | undefined,
  credentialId: string,
  grant: string,
  speechModel: string,
  voices: readonly { id: string }[] | undefined,
) {
  return withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        await lockSpaceSettings(tx, actor);
        const found = await tx.userVoiceCredential.findFirst({
          where: { userId: actor.userId, id: credentialId, koalaVoiceModel: grant },
          select: { id: true },
        });
        if (!found)
          throw new ClientError(
            "FORBIDDEN",
            "La concessione del modello vocale aziendale è cambiata.",
          );
        const target = await voicePreferenceTarget(tx, actor, scope);
        const preference = await findVoicePreference(tx, target, found.id);
        const replacement =
          voices?.length && !voices.some((voice) => voice.id === preference?.voiceId)
            ? voices[0]?.id
            : undefined;
        return saveVoicePreference(tx, target, found.id, {
          speechModel,
          ...(replacement ? { voiceId: replacement } : {}),
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
}

/** Expose only the endpoint of the company model granted to this reader. */
export async function voiceCredentialServer(
  deps: VoiceDeps,
  actor: Actor,
  row: { provider: string; koalaVoiceModel?: string | null },
) {
  if (row.provider !== OPENAI_COMPATIBLE_VOICE_PROVIDER_ID || !row.koalaVoiceModel)
    return undefined;
  const company = await resolveCompanyVoice(
    voiceModelDeps(deps),
    actor,
    row.provider,
    row.koalaVoiceModel,
  ).catch(() => {
    getLogger().warn("company voice endpoint unavailable for disclosure", {
      provider: row.provider,
    });
    return undefined;
  });
  return company ? openAiCompatibleVoiceServer(company.apiKey) : undefined;
}

export function voiceModelDeps(deps: VoiceDeps) {
  return {
    prisma: deps.prisma,
    secretStore: deps.secrets,
    mcpAllowPrivateEndpoint: deps.env?.mcpAllowPrivateEndpoint,
  };
}
