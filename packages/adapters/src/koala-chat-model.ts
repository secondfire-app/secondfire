import { randomUUID } from "node:crypto";
import type {
  ChatModelOption,
  ChatModelTarget,
  ModelRoleChoice,
  ThinkingLevel,
} from "@rakazo/contracts";
import { canonicalPiProviderId } from "@rakazo/contracts";
import { isOwnerStartedRun } from "@rakazo/core";
import { findModelCredential, findModelCredentialById } from "@rakazo/db";
import type {
  ChatConnectionState,
  ChatModelDeps,
  ChatModelScope,
} from "./koala-chat-model-catalog.js";
import {
  loadChatConnection,
  logChatModelError,
  nearestChatThinkingLevel,
  usableChatModel,
} from "./koala-chat-model-catalog.js";
import { isModelProviderAllowed } from "./model-provider-policy.js";
import type { ModelChoice, ModelCredential } from "./model-selection.js";
import { runModelChoice } from "./model-selection.js";

export { loadChatModelConnections, nearestChatThinkingLevel } from "./koala-chat-model-catalog.js";
export class ChatModelUnavailableError extends Error {}
export function chatModelWhere(scope: ChatModelScope, target: ChatModelTarget) {
  return {
    userId: scope.userId,
    spaceId: scope.spaceId,
    ...("botId" in target ? { botId: target.botId } : { groupId: target.groupId }),
  };
}
async function connectionFor(deps: ChatModelDeps, scope: ChatModelScope, choice: ModelRoleChoice) {
  return choice.credentialId
    ? findModelCredentialById(deps.prisma, scope, choice.credentialId, choice.provider)
    : findModelCredential(deps.prisma, scope, choice.provider, choice.modelId);
}
function matchingModel(state: ChatConnectionState | undefined, choice: ModelRoleChoice) {
  return state?.models.find(
    (model) =>
      model.provider === canonicalPiProviderId(choice.provider) && model.modelId === choice.modelId,
  );
}
/** Saves accept exactly an option in the menu's connection list; no successful live read is required. */
export async function validateChatModelChoice(
  deps: ChatModelDeps,
  scope: ChatModelScope,
  choice: ModelRoleChoice,
  states?: ReadonlyMap<string, ChatConnectionState>,
): Promise<ChatModelOption> {
  if (!isModelProviderAllowed(choice.provider))
    throw new ChatModelUnavailableError("Questo fornitore non è ammesso.");
  const credential =
    states && choice.credentialId
      ? states.get(choice.credentialId)?.credential
      : await connectionFor(deps, scope, choice);
  if (!credential || credential.userId !== scope.userId)
    throw new ChatModelUnavailableError("Collega un abbonamento disponibile per te.");
  const state = states
    ? states.get(credential.id)
    : await loadChatConnection(deps, scope, credential);
  const model = matchingModel(state, choice);
  if (!model)
    throw new ChatModelUnavailableError(
      "Questo modello non compare tra quelli disponibili per la connessione.",
    );
  if (choice.thinkingLevel && !model.thinkingLevels.includes(choice.thinkingLevel))
    throw new ChatModelUnavailableError(
      "Questo livello di effort non è disponibile per il modello.",
    );
  return { ...model, thinkingLevel: choice.thinkingLevel ?? null };
}

/** Only menu reads may clear a removed connection or a forbidden provider. */
export async function readChatModelPreference(
  deps: ChatModelDeps,
  scope: ChatModelScope,
  target: ChatModelTarget,
  states?: ReadonlyMap<string, ChatConnectionState>,
  retry = 0,
): Promise<{
  choice: ChatModelOption | null;
  available: boolean;
  unavailableModel: string | null;
  noticeId: string | null;
}> {
  const row = await deps.prisma.chatModelPreference.findFirst({
    where: chatModelWhere(scope, target),
  });
  const empty = {
    choice: null,
    available: false,
    unavailableModel: row?.unavailableModel ?? null,
    noticeId: row?.noticeId ?? null,
  };
  if (!row?.provider || !row.modelId) return empty;
  const saved: ChatModelOption = {
    provider: row.provider,
    modelId: row.modelId,
    credentialId: row.credentialId ?? undefined,
    thinkingLevel: row.thinkingLevel as ThinkingLevel | null,
    name: row.modelName ?? row.modelId,
    thinkingLevels: [],
  };
  let removed = !isModelProviderAllowed(row.provider);
  let state: ChatConnectionState | undefined;
  try {
    const credential =
      states && row.credentialId
        ? states.get(row.credentialId)?.credential
        : await connectionFor(deps, scope, saved);
    removed ||= !credential;
    if (!removed && credential)
      state = states
        ? states.get(credential.id)
        : await loadChatConnection(deps, scope, credential);
    removed ||= state?.allowed === false;
  } catch (error) {
    logChatModelError(error);
  }
  if (removed) {
    const noticeId = randomUUID();
    const unavailableModel = saved.name;
    const updated = await deps.prisma.chatModelPreference.updateMany({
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
        ? readChatModelPreference(deps, scope, target, states, 1)
        : { ...empty, unavailableModel: null, noticeId: null };
    return { choice: null, available: false, unavailableModel, noticeId };
  }
  const model = usableChatModel(state, saved, deps.catalog);
  return {
    ...empty,
    choice: model
      ? {
          ...model,
          thinkingLevel: nearestChatThinkingLevel(row.thinkingLevel, model.thinkingLevels),
        }
      : saved,
    available: Boolean(model),
  };
}
export type ChatRunModelInput = {
  run: ModelChoice & ChatModelScope & { botId: string; trigger: string; modelPinned?: boolean };
  bot: ModelChoice;
  groupId: string | null;
  fromUser: boolean;
};
export function chatRunUsesPreference(input: ChatRunModelInput) {
  const { run, bot, groupId, fromUser } = input;
  const original = runModelChoice(run, bot);
  // Group handoffs also inherit the owner's choice after a routine or webhook.
  return (
    (isOwnerStartedRun(run.trigger, fromUser) || Boolean(groupId && run.trigger === "follow_up")) &&
    !run.modelPinned &&
    !(original.modelProvider && original.modelId && (groupId || original.thinkingLevel !== null))
  );
}
export function applyChatModelChoice(
  input: ChatRunModelInput,
  choice: ModelRoleChoice,
): ModelChoice & { credentialId?: string } {
  const original = runModelChoice(input.run, input.bot);
  if (
    original.modelProvider &&
    original.modelId &&
    (canonicalPiProviderId(original.modelProvider) !== canonicalPiProviderId(choice.provider) ||
      original.modelId !== choice.modelId)
  )
    return original;
  return {
    modelProvider: original.modelProvider ?? choice.provider,
    modelId: original.modelId ?? choice.modelId,
    thinkingLevel: original.thinkingLevel ?? choice.thinkingLevel ?? null,
    credentialId: choice.credentialId,
  };
}
/** Runtime is strictly read-only. Catalog misses and errors preserve the stored preference. */
export async function resolveChatModelPreference(
  deps: ChatModelDeps,
  input: ChatRunModelInput,
): Promise<ModelChoice & { credentialId?: string; credential?: ModelCredential }> {
  const original = runModelChoice(input.run, input.bot);
  if (!chatRunUsesPreference(input)) return original;
  try {
    const { run, groupId } = input;
    const row = await deps.prisma.chatModelPreference.findFirst({
      where: chatModelWhere(run, groupId ? { groupId } : { botId: run.botId }),
    });
    if (!row?.provider || !row.modelId || !isModelProviderAllowed(row.provider)) return original;
    const choice = {
      provider: row.provider,
      modelId: row.modelId,
      credentialId: row.credentialId ?? undefined,
      thinkingLevel: row.thinkingLevel as ThinkingLevel | null,
    };
    const credential = await connectionFor(deps, run, choice);
    if (!credential || credential.userId !== run.userId) return original;
    const state = await loadChatConnection(deps, run, credential);
    const model = usableChatModel(state, choice, deps.catalog);
    if (!model) return original;
    const result = applyChatModelChoice(input, {
      ...choice,
      credentialId: credential.id,
      thinkingLevel: nearestChatThinkingLevel(row.thinkingLevel, model.thinkingLevels),
    });
    return result.credentialId
      ? {
          ...result,
          thinkingLevel: nearestChatThinkingLevel(result.thinkingLevel, model.thinkingLevels),
          credential,
        }
      : result;
  } catch (error) {
    logChatModelError(error);
    return original;
  }
}
