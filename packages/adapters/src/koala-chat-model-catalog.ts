import type { SecretStore } from "@rakazo/adapter-kit";
import type {
  ChatModelOption,
  ModelCatalogEntry,
  ModelRoleChoice,
  ModelSettings,
  ThinkingLevel,
} from "@rakazo/contracts";
import { canonicalPiProviderId } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { isModelProviderAllowed, koalaPickerAdmits } from "./model-provider-policy.js";
import { parseModelSecret } from "./models/model-secret.js";
import type { ModelCredential } from "./models/model-selection.js";
import {
  compatibleThinkingLevels,
  enabledOpenAiCompatibleModelIds,
} from "./models/model-selection.js";
import type { ModelCredentialAuthKind } from "./runtime/pi/models/pi-catalog-availability.js";
import {
  catalogModelAvailableForAuth,
  listAvailablePiCatalog,
  modelCredentialAuthKind,
} from "./runtime/pi/models/pi-catalog-availability.js";
import { liveCatalogEntry } from "./runtime/pi/models/pi-live-catalog.js";

export type ChatModelScope = { userId: string; spaceId: string };
export type ChatModelDeps = {
  prisma: PrismaClient;
  secretStore: Pick<SecretStore, "load">;
  /** Already available catalog: a run never asks the network to fill it. */
  catalog?: readonly ModelCatalogEntry[];
};
export type ChatConnectionState = {
  credential: NonNullable<ModelCredential>;
  models: ChatModelOption[];
  allowed?: boolean;
  authKind?: ModelCredentialAuthKind;
  modelSettings?: Record<string, ModelSettings>;
};
export function logChatModelError(error: unknown) {
  getLogger().warn("Chat model preference unavailable", {
    errorName: error instanceof Error ? error.name : typeof error,
  });
}
const efforts: ThinkingLevel[] = ["minimal", "low", "medium", "high", "xhigh", "max"];
export function nearestChatThinkingLevel(
  level: string | null | undefined,
  levels: ThinkingLevel[],
) {
  const index = efforts.indexOf((level ?? "medium") as ThinkingLevel);
  return (
    [...levels].sort(
      (a, b) =>
        Math.abs(efforts.indexOf(a) - index) - Math.abs(efforts.indexOf(b) - index) ||
        efforts.indexOf(b) - efforts.indexOf(a),
    )[0] ?? null
  );
}

/** The menu and saves use this same list, with the connection's actual auth kind. No live reads. */
export function chatConnectionModels(
  credential: NonNullable<ModelCredential>,
  plaintext: string,
  catalog?: readonly ModelCatalogEntry[],
): ChatConnectionState {
  const provider = canonicalPiProviderId(credential.provider);
  const secret = parseModelSecret(plaintext);
  const kind = modelCredentialAuthKind(secret);
  const allowed = isModelProviderAllowed(provider, kind === "oauth" ? "oauth" : "api-key");
  const connection = { credential, allowed, authKind: kind, modelSettings: secret.models };
  if (!allowed) return { ...connection, models: [] };
  if (kind === "openai_compatible") {
    const models = enabledOpenAiCompatibleModelIds(secret, credential.defaultModel)
      // Koala fork: only what Koala Gateway sends, to this connection's own address.
      .filter((modelId) =>
        koalaPickerAdmits(
          provider,
          modelId,
          ["api-key"],
          secret.kind === "openai_compatible" ? secret.baseUrl : undefined,
        ),
      )
      .map((modelId) => {
        const thinkingLevels = (
          compatibleThinkingLevels(credential, plaintext, modelId).allowed ?? []
        ).filter((level) => level !== "off") as ThinkingLevel[];
        return {
          provider,
          modelId,
          credentialId: credential.id,
          name: modelId,
          thinkingLevels,
          thinkingLevel: nearestChatThinkingLevel(credential.thinkingLevel, thinkingLevels),
        };
      });
    return { ...connection, models };
  }
  const entries: readonly ModelCatalogEntry[] =
    catalog ?? listAvailablePiCatalog({ [provider]: kind });
  const models = entries
    .filter(
      (entry) =>
        entry.provider === provider &&
        !entry.placeholder &&
        entry.personalConnectionAllowed !== false &&
        (!entry.credentialIds || entry.credentialIds.includes(credential.id)) &&
        (kind === "oauth" ? entry.auth !== "api-key" : entry.auth !== "oauth") &&
        // Koala fork: only what Koala Gateway sends with this connection's method.
        koalaPickerAdmits(provider, entry.id, [kind === "oauth" ? "oauth" : "api-key"]),
    )
    .map((entry) => {
      const thinkingLevels = (entry.thinkingLevels ?? []).filter((level) => level !== "off");
      return {
        provider,
        modelId: entry.id,
        credentialId: credential.id,
        name: entry.label,
        thinkingLevels,
        thinkingLevel: nearestChatThinkingLevel(credential.thinkingLevel, thinkingLevels),
      };
    });
  return { ...connection, models };
}

/** Saved choices use the same local description as the original settings path; never fetch a catalog. */
export function usableChatModel(
  state: ChatConnectionState | undefined,
  choice: ModelRoleChoice,
  // Test-only override; production uses the bundled catalog and local live descriptions.
  catalog?: readonly ModelCatalogEntry[],
): ChatModelOption | undefined {
  try {
    if (!state?.allowed || !state.authKind) return undefined;
    const provider = canonicalPiProviderId(choice.provider);
    if (canonicalPiProviderId(state.credential.provider) !== provider) return undefined;
    if (state.authKind === "openai_compatible")
      return state.models.find((model) => model.modelId === choice.modelId);
    // Koala fork: a saved choice Koala Gateway no longer admits is unavailable, not usable.
    if (
      !koalaPickerAdmits(provider, choice.modelId, [
        state.authKind === "oauth" ? "oauth" : "api-key",
      ])
    )
      return undefined;
    const entry: ModelCatalogEntry | undefined =
      (catalog ?? listAvailablePiCatalog({ [provider]: state.authKind })).find(
        (entry) => entry.provider === provider && entry.id === choice.modelId && !entry.placeholder,
      ) ?? liveCatalogEntry(provider, choice.modelId, state.modelSettings?.[choice.modelId]);
    if (
      !entry ||
      entry.personalConnectionAllowed === false ||
      !catalogModelAvailableForAuth(provider, choice.modelId, state.authKind, entry.auth) ||
      (state.authKind === "oauth" ? entry.auth === "api-key" : entry.auth === "oauth")
    )
      return undefined;
    return {
      provider,
      modelId: choice.modelId,
      credentialId: state.credential.id,
      name: entry.label,
      thinkingLevels: (entry.thinkingLevels ?? []).filter((level) => level !== "off"),
      thinkingLevel: choice.thinkingLevel ?? null,
    };
  } catch (error) {
    logChatModelError(error);
    return undefined;
  }
}

/** Each Koala call owns its loaded material. Failures and abort signals are never cached. */
export async function loadChatConnection(
  deps: ChatModelDeps,
  scope: ChatModelScope,
  credential: NonNullable<ModelCredential>,
): Promise<ChatConnectionState> {
  if (!isModelProviderAllowed(credential.provider))
    return { credential, allowed: false, models: [] };
  const secret = await deps.prisma.secret.findFirst({
    where: { id: credential.secretId, userId: scope.userId, spaceId: null },
  });
  if (!secret) return { credential, models: [] };
  const plaintext = await deps.secretStore.load(secret.ciphertext, secret.id);
  return chatConnectionModels(credential, plaintext, deps.catalog);
}

/** One load per connection in this request; callers pass the resulting state explicitly. */
export async function loadChatModelConnections(deps: ChatModelDeps, scope: ChatModelScope) {
  const rows = await deps.prisma.userModelCredential.findMany({
    where: { userId: scope.userId },
    include: { userPreferences: { where: { userId: scope.userId } } },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
  });
  const states = new Map<string, ChatConnectionState>();
  for (const row of rows) {
    const preference = row.userPreferences?.[0];
    const credential = {
      ...row,
      defaultModel: preference?.modelId ?? null,
      thinkingLevel: preference?.thinkingLevel ?? null,
    };
    try {
      states.set(row.id, await loadChatConnection(deps, scope, credential));
    } catch (error) {
      logChatModelError(error);
      states.set(row.id, { credential, models: [] });
    }
  }
  const connections = [...states.values()]
    .filter((state) => state.models.length)
    .map(({ credential, models }) => ({ id: credential.id, label: credential.label, models }));
  return { states, connections };
}
