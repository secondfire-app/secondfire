import { randomUUID } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import type {
  ChatModelOption,
  ChatModelTarget,
  ModelRoleChoice,
  ThinkingLevel,
} from "@rakazo/contracts";
import { canonicalPiProviderId } from "@rakazo/contracts";
import { isOwnerStartedRun } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { isModelProviderAllowed } from "./model-provider-policy.js";
import { parseModelSecret } from "./model-secret.js";
import type { ModelChoice, ModelCredential } from "./model-selection.js";
import {
  compatibleThinkingLevels,
  findConnectedModelCredential,
  loadStoredModelSecret,
  runModelChoice,
  validateModelAuthAvailability,
} from "./model-selection.js";
import type { CodexLiveCatalog } from "./pi-codex-catalog.js";
import { applyCodexLiveCatalog, codexLiveCatalogsForSpace } from "./pi-codex-catalog.js";
import type { CatalogReads } from "./pi-live-catalog.js";
import {
  applyProviderLiveCatalog,
  liveCatalogEntry,
  providerCatalogCache,
  providerLiveCatalogsForSpace,
  readOnce,
} from "./pi-live-catalog.js";
import { catalogProviderProbeBaseUrl, listPiCatalog } from "./pi-models.js";

type Scope = { userId: string; spaceId: string };
type Deps = {
  prisma: PrismaClient;
  secretStore: Pick<SecretStore, "load">;
  codexCatalog?: CodexLiveCatalog;
  reads?: CatalogReads;
};

/** A request/attempt owns these promises; neither rows nor plaintext survive it. */
export function createChatModelRequest<T extends Deps>(deps: T): T & { reads: CatalogReads } {
  const reads: CatalogReads = new Map();
  // Local/no-secret executors may never need a store; keep that requirement lazy.
  if (!deps.secretStore) return { ...deps, reads };
  const load = (...args: Parameters<SecretStore["load"]>) =>
    readOnce(reads, `chat-plaintext:${JSON.stringify(args)}`, () => deps.secretStore.load(...args));
  const secretStore = new Proxy(deps.secretStore, {
    get(target, key) {
      if (key === "load") return load;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { ...deps, reads, secretStore };
}
export class ChatModelUnavailableError extends Error {}
export class ChatModelTemporarilyUnavailableError extends Error {}

const effortOrder: ThinkingLevel[] = ["minimal", "low", "medium", "high", "xhigh", "max"];
function nearestEffort(level: ThinkingLevel, levels: ThinkingLevel[]): ThinkingLevel | null {
  const index = effortOrder.indexOf(level);
  return (
    [...levels].sort(
      (a, b) =>
        Math.abs(effortOrder.indexOf(a) - index) - Math.abs(effortOrder.indexOf(b) - index) ||
        effortOrder.indexOf(b) - effortOrder.indexOf(a),
    )[0] ?? null
  );
}
function choiceCredential(deps: Deps, scope: Scope, choice: ModelRoleChoice) {
  return readOnce(
    deps.reads,
    `chat-credential:${JSON.stringify([scope, choice.provider, choice.modelId, choice.credentialId])}`,
    () =>
      findConnectedModelCredential(
        deps.prisma,
        deps.secretStore,
        scope,
        choice.provider,
        choice.modelId,
        { credentialId: choice.credentialId, codexCatalog: deps.codexCatalog },
      ),
  );
}

/** Validate writes strictly; reads may repair an effort whose supported levels changed. */
export async function validateChatModelChoice(
  dependencies: Deps,
  scope: Scope,
  choice: ModelRoleChoice,
  options: { repairEffort?: boolean } = {},
): Promise<ChatModelOption> {
  const deps = dependencies.reads ? dependencies : createChatModelRequest(dependencies);
  const provider = canonicalPiProviderId(choice.provider);
  if (!isModelProviderAllowed(provider))
    throw new ChatModelUnavailableError("Questo fornitore non è ammesso.");
  const credential = await choiceCredential(deps, scope, { ...choice, provider });
  if (!credential || credential.userId !== scope.userId)
    throw new ChatModelUnavailableError("Collega un abbonamento disponibile per te.");
  const loaded = await loadStoredModelSecret(
    deps.prisma,
    deps.secretStore,
    scope.userId,
    credential.secretId,
    deps.reads,
  );
  if (loaded.status === "missing")
    throw new ChatModelUnavailableError("La connessione non è più disponibile.");
  if (loaded.status !== "loaded")
    throw new ChatModelTemporarilyUnavailableError("Non riesco a leggere la connessione.");
  const secret = parseModelSecret(loaded.plaintext);
  if (!isModelProviderAllowed(provider, secret.kind === "oauth" ? "oauth" : "api-key"))
    throw new ChatModelUnavailableError("Questo fornitore non è ammesso.");
  const catalog = await readConnectionCatalog(
    deps,
    scope,
    { ...credential, provider },
    new Set([`${provider}:${choice.modelId}`]),
  );
  if (catalog.liveIds && !catalog.liveIds.has(choice.modelId))
    throw new ChatModelUnavailableError("Questo modello non è più disponibile per te.");
  const entry = catalog.entries.find((item) => item.id === choice.modelId);
  const bundled = listPiCatalog().some(
    (item) => item.provider === provider && item.id === choice.modelId,
  );
  if (
    provider !== "openai-compatible" &&
    ((!catalog.liveIds &&
      (!bundled ||
        provider === "openai-codex" ||
        (providerCatalogCache.enabled && catalogProviderProbeBaseUrl(provider)))) ||
      !entry)
  )
    throw new ChatModelTemporarilyUnavailableError(
      "Non riesco a verificare il catalogo dei modelli.",
    );
  const authError = validateModelAuthAvailability(provider, choice.modelId, loaded.plaintext);
  if (authError && !catalog.liveIds?.has(choice.modelId))
    throw new ChatModelUnavailableError(authError);
  let levels: readonly string[] = entry?.thinkingLevels ?? [];
  if (provider === "openai-compatible") {
    const compatible = compatibleThinkingLevels(credential, loaded.plaintext, choice.modelId);
    if (
      secret.kind !== "openai_compatible" ||
      (secret.enabledModelIds !== undefined && !compatible.enabledModelIds.includes(choice.modelId))
    )
      throw new ChatModelUnavailableError("Questo modello non è più disponibile per te.");
    levels = compatible.allowed ?? [];
  }
  const thinkingLevels = levels.filter((level) => level !== "off") as ThinkingLevel[];
  let thinkingLevel = choice.thinkingLevel;
  if (thinkingLevel && !thinkingLevels.includes(thinkingLevel)) {
    if (!options.repairEffort)
      throw new ChatModelUnavailableError(
        "Questo livello di effort non è disponibile per il modello.",
      );
    thinkingLevel = nearestEffort(thinkingLevel, thinkingLevels);
  }
  return {
    ...choice,
    provider,
    credentialId: credential.id,
    thinkingLevel,
    name: entry?.label ?? choice.modelId,
    thinkingLevels,
  };
}

async function readConnectionCatalog(
  dependencies: Deps,
  scope: Scope,
  credential: { provider: string; secretId: string },
  selected: ReadonlySet<string> = new Set(),
) {
  const deps = dependencies.reads ? dependencies : createChatModelRequest(dependencies);
  const provider = canonicalPiProviderId(credential.provider);
  const auth = {
    byProvider: {
      [provider]: provider === "openai-codex" ? ("oauth" as const) : ("api_key" as const),
    },
    byModel: {},
    secretIdByProvider: { [provider]: credential.secretId },
  };
  const base = listPiCatalog().filter((entry) => entry.provider === provider);
  for (const key of selected) {
    const id = key.slice(provider.length + 1);
    if (!key.startsWith(`${provider}:`) || base.some((entry) => entry.id === id)) continue;
    const saved = liveCatalogEntry(provider, id);
    if (saved) base.push(saved);
  }
  const live = await readOnce(
    deps.reads,
    `chat-catalog:${scope.userId}:${provider}:${credential.secretId}`,
    async () => {
      const loaded = await loadStoredModelSecret(
        deps.prisma,
        deps.secretStore,
        scope.userId,
        credential.secretId,
        deps.reads,
      );
      if (loaded.status !== "loaded") return { codex: new Map(), provider: new Map() };
      // Both catalog readers only need these owned rows; reuse the read and decryption above.
      const prisma = {
        secret: {
          findMany: async () => [{ id: credential.secretId, ciphertext: loaded.ciphertext }],
        },
      } as unknown as PrismaClient;
      const secretStore = { load: async () => loaded.plaintext };
      if (provider === "openai-codex" && deps.codexCatalog)
        return {
          codex: await codexLiveCatalogsForSpace(
            prisma,
            secretStore,
            scope,
            auth,
            deps.codexCatalog,
          ),
          provider: new Map<string, string[]>(),
        };
      return {
        codex: new Map(),
        provider: await providerLiveCatalogsForSpace(
          prisma,
          secretStore,
          scope,
          auth,
          providerCatalogCache,
        ),
      };
    },
  );
  const codex = live.codex.get(credential.secretId);
  const providerIds = live.provider.get(credential.secretId);
  return {
    entries:
      provider === "openai-codex"
        ? applyCodexLiveCatalog(base, auth, live.codex, selected)
        : applyProviderLiveCatalog(base, auth, live.provider, selected),
    liveIds: codex
      ? new Set<string>(codex.map((model: { slug: string }) => model.slug))
      : providerIds
        ? new Set<string>(providerIds)
        : undefined,
  };
}
/** Reuse one connection's catalog within this request, never across people or requests. */
export async function chatConnectionCatalog(
  deps: Deps,
  scope: Scope,
  credential: { provider: string; secretId: string },
  selected?: ReadonlySet<string>,
) {
  return (await readConnectionCatalog(deps, scope, credential, selected)).entries;
}

export function chatModelWhere(scope: Scope, target: ChatModelTarget) {
  return {
    userId: scope.userId,
    spaceId: scope.spaceId,
    ...("botId" in target ? { botId: target.botId } : { groupId: target.groupId }),
  };
}

/** Keep the invalidation notice after clearing a choice, including when a run discovers it first. */
export async function readChatModelPreference(
  dependencies: Deps,
  scope: Scope,
  target: ChatModelTarget,
  retry = 0,
): Promise<{
  choice: ChatModelOption | null;
  unavailableModel: string | null;
  noticeId: string | null;
}> {
  const deps = dependencies.reads ? dependencies : createChatModelRequest(dependencies);
  const row = await deps.prisma.chatModelPreference.findFirst({
    where: chatModelWhere(scope, target),
  });
  if (!row) return { choice: null, unavailableModel: null, noticeId: null };
  if (!row.provider || !row.modelId)
    return { choice: null, unavailableModel: row.unavailableModel, noticeId: row.noticeId };
  try {
    const choice = await validateChatModelChoice(
      deps,
      scope,
      {
        provider: row.provider,
        modelId: row.modelId,
        credentialId: row.credentialId ?? undefined,
        thinkingLevel: row.thinkingLevel as ThinkingLevel | null,
      },
      { repairEffort: true },
    );
    if (choice.thinkingLevel !== row.thinkingLevel) {
      await deps.prisma.chatModelPreference.updateMany({
        where: {
          ...chatModelWhere(scope, target),
          id: row.id,
          provider: row.provider,
          modelId: row.modelId,
          thinkingLevel: row.thinkingLevel,
        },
        data: { thinkingLevel: choice.thinkingLevel ?? null },
      });
    }
    return { choice, unavailableModel: row.unavailableModel, noticeId: row.noticeId };
  } catch (error) {
    if (!(error instanceof ChatModelUnavailableError))
      return { choice: null, unavailableModel: row.unavailableModel, noticeId: row.noticeId };
    const noticeId = randomUUID();
    const unavailableModel = row.modelName ?? row.modelId;
    const updated = await deps.prisma.chatModelPreference.updateMany({
      // A concurrent save must never be cleared by an older availability check.
      where: {
        ...chatModelWhere(scope, target),
        id: row.id,
        provider: row.provider,
        modelId: row.modelId,
        credentialId: row.credentialId,
        thinkingLevel: row.thinkingLevel,
      },
      data: {
        provider: null,
        modelId: null,
        credentialId: null,
        thinkingLevel: null,
        modelName: null,
        unavailableModel,
        noticeId,
      },
    });
    if (!updated.count)
      return retry === 0
        ? readChatModelPreference(deps, scope, target, 1)
        : { choice: null, unavailableModel: null, noticeId: null };
    return { choice: null, unavailableModel, noticeId };
  }
}

/** Single runtime hook: pinned agent/run, then personal chat choice, then the existing main model. */
export async function resolveChatModelPreference(
  dependencies: Deps,
  input: {
    run: ModelChoice & Scope & { botId: string; trigger: string; modelPinned?: boolean };
    bot: ModelChoice;
    groupId: string | null;
    fromUser: boolean;
  },
): Promise<ModelChoice & { credentialId?: string; credential?: ModelCredential }> {
  const deps = dependencies.reads ? dependencies : createChatModelRequest(dependencies);
  const { run, bot, groupId, fromUser } = input;
  const original = runModelChoice(run, bot);
  if (
    !(isOwnerStartedRun(run.trigger, fromUser) || (groupId && run.trigger === "follow_up")) ||
    run.modelPinned ||
    (original.modelProvider && original.modelId && (groupId || original.thinkingLevel !== null))
  )
    return original;
  const { choice } = await readChatModelPreference(
    deps,
    run,
    groupId ? { groupId } : { botId: run.botId },
  );
  if (!choice) return original;
  const credential = await choiceCredential(deps, run, choice);
  if (original.modelProvider && original.modelId) {
    if (
      original.thinkingLevel !== null ||
      canonicalPiProviderId(original.modelProvider) !== choice.provider ||
      original.modelId !== choice.modelId
    )
      return original;
    return {
      ...original,
      thinkingLevel: choice.thinkingLevel ?? null,
      credentialId: choice.credentialId,
      credential,
    };
  }
  return {
    modelProvider: choice.provider,
    modelId: choice.modelId,
    thinkingLevel: original.thinkingLevel ?? choice.thinkingLevel ?? null,
    credentialId: choice.credentialId,
    credential,
  };
}
