import type { SecretStore } from "@rakazo/adapter-kit";
import { SecretStoreUnavailableError } from "@rakazo/adapter-kit";
import type {
  ChatModelOption,
  ModelCatalogEntry,
  ModelRoleChoice,
  ModelSettings,
  ThinkingLevel,
} from "@rakazo/contracts";
import { canonicalPiProviderId } from "@rakazo/contracts";
import type { PrismaClient, ReviewedCompanyConnection } from "@rakazo/db";
import { organizationModelConnectionIn, readKoalaCompanyModels } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { CompanyCatalogSettings } from "./koala-company-model-availability.js";
import { companySettingsCatalog } from "./koala-company-model-availability.js";
import { isModelProviderAllowed, koalaPickerAdmits } from "./model-provider-policy.js";
import { modelCredentialDto } from "./models/model-connect.js";
import { modelProviderAllowed, modelProviderAllowlist } from "./models/model-provider-allowlist.js";
import { ORGANIZATION_MODEL_CONNECTION_PREFIX } from "./models/model-roles.js";
import { parseModelSecret } from "./models/model-secret.js";
import type { ModelCredential } from "./models/model-selection.js";
import {
  compatibleThinkingLevels,
  enabledOpenAiCompatibleModelIds,
} from "./models/model-selection.js";
import { connectionModelSettings } from "./models/model-settings.js";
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
  withCredentialSummary?: boolean;
  settings?: CompanyCatalogSettings;
  validation?: {
    choices: readonly ModelRoleChoice[];
    sources: Map<string, ReviewedCompanyConnection>;
  };
};
export type ChatConnectionState = {
  supportsImages?: boolean;
  imageModels?: Set<string>;
  modelsAllowingThinkingOff?: Set<string>;
  catalogEntries?: ReadonlyMap<string, ModelCatalogEntry>;
  summary?: ReturnType<typeof modelCredentialDto>;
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
  liveAuth?: ReadonlySet<string>,
): ChatConnectionState {
  const provider = canonicalPiProviderId(credential.provider);
  const secret = parseModelSecret(plaintext);
  const kind = modelCredentialAuthKind(secret);
  const allowed = isModelProviderAllowed(provider, kind === "oauth" ? "oauth" : "api-key");
  const connection = { credential, allowed, authKind: kind, modelSettings: secret.models };
  if (!allowed || (secret.kind === "oauth" && secret.reconnectRequired))
    return { ...connection, models: [] };
  const modelsAllowingThinkingOff = new Set<string>();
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
        const offered = compatibleThinkingLevels(credential, plaintext, modelId).allowed ?? [];
        if (offered.includes("off")) modelsAllowingThinkingOff.add(modelId);
        const thinkingLevels = offered.filter((level) => level !== "off") as ThinkingLevel[];
        return {
          provider,
          modelId,
          credentialId: credential.id,
          name: modelId,
          thinkingLevels,
          thinkingLevel: nearestChatThinkingLevel(credential.thinkingLevel, thinkingLevels),
        };
      });
    return { ...connection, models, modelsAllowingThinkingOff };
  }
  const entries: readonly ModelCatalogEntry[] =
    catalog ?? listAvailablePiCatalog({ [provider]: kind });
  const models = entries
    .filter(
      (entry) =>
        entry.provider === provider &&
        !entry.placeholder &&
        entry.personalConnectionAllowed !== false &&
        (liveAuth?.has(entry.id) ||
          catalogModelAvailableForAuth(provider, entry.id, kind, entry.auth)) &&
        (!entry.credentialIds || entry.credentialIds.includes(credential.id)) &&
        (kind === "oauth" ? entry.auth !== "api-key" : entry.auth !== "oauth") &&
        // Koala fork: only what Koala Gateway sends with this connection's method.
        koalaPickerAdmits(provider, entry.id, [kind === "oauth" ? "oauth" : "api-key"]),
    )
    .map((entry) => {
      if (entry.thinkingLevels?.includes("off")) modelsAllowingThinkingOff.add(entry.id);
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
  return { ...connection, models, modelsAllowingThinkingOff };
}

/** Saved choices use the same local description as the original settings path; never fetch a catalog. */
export function usableChatModel(
  state: ChatConnectionState | undefined,
  choice: ModelRoleChoice,
  // Test-only override; production uses the bundled catalog and local live descriptions.
  catalog?: readonly ModelCatalogEntry[],
): ChatModelOption | undefined {
  try {
    if (
      !state?.allowed ||
      !state.authKind ||
      !state.models.some((model) => model.modelId === choice.modelId)
    )
      return undefined;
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

/** One load per connection in this request; callers pass the resulting state explicitly. */
export async function loadChatModelConnections(deps: ChatModelDeps, scope: ChatModelScope) {
  const rows = await readKoalaCompanyModels(
    scope,
    "list the model connections of this member’s company",
    () =>
      deps.prisma.organizationModelConnection.findMany({
        where: organizationModelConnectionIn(scope),
        include: { grantedModels: { select: { modelId: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
  );
  const states = new Map<string, ChatConnectionState>();
  let storeFailure: SecretStoreUnavailableError | undefined;
  const providers = modelProviderAllowlist();
  for (const row of rows) {
    if (!modelProviderAllowed(providers, row.provider) || !isModelProviderAllowed(row.provider))
      continue;
    const id = ORGANIZATION_MODEL_CONNECTION_PREFIX + row.id;
    try {
      // A company connection may list several explicitly enabled models on one compatible endpoint.
      const plaintext = await deps.secretStore.load(row.ciphertext, row.secretId);
      const credential = {
        ...row,
        id,
        userId: scope.userId,
        updatedAt: row.createdAt,
        defaultModel: row.modelId,
        thinkingLevel: null,
      };
      const granted = new Set(row.grantedModels.map((entry) => entry.modelId));
      const settings =
        deps.settings && deps.catalog
          ? await companySettingsCatalog(deps.settings, row, plaintext, granted, deps.catalog)
          : undefined;
      const state = chatConnectionModels(
        credential,
        plaintext,
        settings?.entries ?? deps.catalog,
        settings?.liveAuth,
      );
      state.supportsImages = row.supportsImages;
      if (settings)
        state.catalogEntries = new Map(settings.entries.map((entry) => [entry.id, entry]));
      state.models = state.models.filter((model) => granted.has(model.modelId));
      if (!state.models.length) continue;
      if (state.authKind === "openai_compatible") {
        const stored = parseModelSecret(plaintext);
        state.imageModels = new Set(
          state.models
            .filter(
              ({ modelId }) =>
                connectionModelSettings(stored, row.provider, modelId, credential).images === true,
            )
            .map(({ modelId }) => modelId),
        );
      }
      const visible = new Set(state.models.map((model) => model.modelId));
      if (!visible.has(credential.defaultModel)) credential.defaultModel = state.models[0]!.modelId;
      if (state.modelSettings)
        state.modelSettings = Object.fromEntries(
          Object.entries(state.modelSettings).filter(([model]) => visible.has(model)),
        );
      if (deps.withCredentialSummary) {
        const summary = modelCredentialDto(credential, plaintext);
        if (summary.enabledModelIds)
          summary.enabledModelIds = summary.enabledModelIds.filter((model) => visible.has(model));
        if (summary.visionModelIds)
          summary.visionModelIds = summary.visionModelIds.filter((model) => visible.has(model));
        if (summary.modelSettings) summary.modelSettings = state.modelSettings;
        state.summary = summary;
      }
      deps.validation?.sources.set(id, {
        id: row.id,
        organizationId: row.organizationId,
        provider: row.provider,
        secretId: row.secretId,
        ciphertext: row.ciphertext,
      });
      states.set(id, state);
    } catch (error) {
      if (error instanceof SecretStoreUnavailableError) storeFailure = error;
      if (
        error instanceof SecretStoreUnavailableError &&
        deps.validation?.choices.some(
          (choice) =>
            canonicalPiProviderId(choice.provider) === canonicalPiProviderId(row.provider) &&
            (!choice.credentialId || choice.credentialId === id) &&
            row.grantedModels.some((grant) => grant.modelId === choice.modelId),
        )
      )
        throw error;
      logChatModelError(error);
    }
  }
  if (!states.size && storeFailure) throw storeFailure;
  const connections = [...states.values()].map(({ credential, models }) => ({
    id: credential.id,
    label: credential.label,
    models,
  }));
  return { states, connections };
}
