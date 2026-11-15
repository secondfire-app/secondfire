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
import type { ModelChoice } from "./model-selection.js";
import {
  connectionServesModel,
  findConnectedModelCredential,
  prepareAllowedThinkingLevels,
  runModelChoice,
  validateConnectedModelChoice,
  validateStoredModelAuth,
} from "./model-selection.js";
import type { CodexLiveCatalog } from "./pi-codex-catalog.js";
import { applyCodexLiveCatalog, codexLiveCatalogsForSpace } from "./pi-codex-catalog.js";
import {
  applyProviderLiveCatalog,
  providerCatalogCache,
  providerLiveCatalogsForSpace,
} from "./pi-live-catalog.js";
import { listPiCatalog } from "./pi-models.js";

type Scope = { userId: string; spaceId: string };
type Deps = {
  prisma: PrismaClient;
  secretStore: Pick<SecretStore, "load">;
  codexCatalog?: CodexLiveCatalog;
};

/** Only permanent choice failures clear a preference; transport/secret-store failures still throw. */
export class ChatModelUnavailableError extends Error {}

/** Validate the person's own connection, installation policy, model and effort on every write/read. */
export async function validateChatModelChoice(
  deps: Deps,
  scope: Scope,
  choice: ModelRoleChoice,
): Promise<ChatModelOption> {
  const provider = canonicalPiProviderId(choice.provider);
  const resolution = { credentialId: choice.credentialId, codexCatalog: deps.codexCatalog };
  const credential = await findConnectedModelCredential(
    deps.prisma,
    deps.secretStore,
    scope,
    provider,
    choice.modelId,
    resolution,
  );
  if (!credential || credential.userId !== scope.userId)
    throw new ChatModelUnavailableError("Collega un abbonamento disponibile per te.");
  const error = await validateConnectedModelChoice(
    deps.prisma,
    deps.secretStore,
    scope,
    provider,
    choice.modelId,
    resolution,
  );
  const authError = await validateStoredModelAuth(
    deps.prisma,
    deps.secretStore,
    scope.userId,
    credential.secretId,
    provider,
    choice.modelId,
    deps.codexCatalog,
  );
  if (
    error ||
    authError ||
    !(await connectionServesModel(deps, scope.userId, credential, provider, choice.modelId))
  )
    throw new ChatModelUnavailableError("Questo modello non è disponibile per te.");
  const catalog = await chatConnectionCatalog(deps, scope, { ...credential, provider });
  const entry = catalog.find((item) => item.id === choice.modelId);
  if (!entry && provider !== "openai-compatible")
    throw new ChatModelUnavailableError("Questo modello non è più disponibile per te.");
  const { allowed } = await prepareAllowedThinkingLevels(
    deps,
    scope,
    provider,
    choice.modelId,
    resolution,
  );
  const thinkingLevels = (
    provider === "openai-compatible" ? (allowed ?? []) : (entry?.thinkingLevels ?? [])
  ).filter((level) => level !== "off") as ThinkingLevel[];
  if (choice.thinkingLevel && !thinkingLevels.includes(choice.thinkingLevel))
    throw new ChatModelUnavailableError(
      "Questo livello di effort non è disponibile per il modello.",
    );
  return {
    ...choice,
    provider,
    credentialId: credential.id,
    name: entry?.label ?? choice.modelId,
    thinkingLevels,
  };
}

/** Reuse provider catalogs, scoped to exactly this person's connection; retired saved models are not retained. */
export async function chatConnectionCatalog(
  deps: Deps,
  scope: Scope,
  credential: { provider: string; secretId: string },
) {
  const provider = canonicalPiProviderId(credential.provider);
  const auth = {
    byProvider: {
      [provider]: provider === "openai-codex" ? ("oauth" as const) : ("api_key" as const),
    },
    byModel: {},
    secretIdByProvider: { [provider]: credential.secretId },
  };
  const base = listPiCatalog().filter((entry) => entry.provider === provider);
  if (provider === "openai-codex" && deps.codexCatalog) {
    const live = await codexLiveCatalogsForSpace(
      deps.prisma,
      deps.secretStore,
      scope,
      auth,
      deps.codexCatalog,
    );
    return applyCodexLiveCatalog(base, auth, live);
  }
  const live = await providerLiveCatalogsForSpace(
    deps.prisma,
    deps.secretStore,
    scope,
    auth,
    providerCatalogCache,
  );
  return applyProviderLiveCatalog(base, auth, live);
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
  deps: Deps,
  scope: Scope,
  target: ChatModelTarget,
): Promise<{
  choice: ChatModelOption | null;
  unavailableModel: string | null;
  noticeId: string | null;
}> {
  const row = await deps.prisma.chatModelPreference.findFirst({
    where: chatModelWhere(scope, target),
  });
  if (!row) return { choice: null, unavailableModel: null, noticeId: null };
  if (!row.provider || !row.modelId)
    return { choice: null, unavailableModel: row.unavailableModel, noticeId: row.noticeId };
  try {
    const choice = await validateChatModelChoice(deps, scope, {
      provider: row.provider,
      modelId: row.modelId,
      credentialId: row.credentialId ?? undefined,
      thinkingLevel: row.thinkingLevel as ThinkingLevel | null,
    });
    return { choice, unavailableModel: row.unavailableModel, noticeId: row.noticeId };
  } catch (error) {
    if (!(error instanceof ChatModelUnavailableError)) throw error;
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
    if (!updated.count) return readChatModelPreference(deps, scope, target);
    return { choice: null, unavailableModel, noticeId };
  }
}

/** Single runtime hook: pinned agent/run, then personal chat choice, then the existing main model. */
export async function resolveChatModelPreference(
  deps: Deps,
  input: {
    run: ModelChoice & Scope & { botId: string; trigger: string; modelPinned?: boolean };
    bot: ModelChoice;
    groupId: string | null;
    fromUser: boolean;
  },
): Promise<ModelChoice & { credentialId?: string }> {
  const { run, bot, groupId, fromUser } = input;
  const original = runModelChoice(run, bot);
  if (
    !isOwnerStartedRun(run.trigger, fromUser) ||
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
    };
  }
  return {
    modelProvider: choice.provider,
    modelId: choice.modelId,
    thinkingLevel: choice.thinkingLevel ?? null,
    credentialId: choice.credentialId,
  };
}
