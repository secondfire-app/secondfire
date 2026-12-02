import type {
  ChatModelOption,
  ChatModelTarget,
  ModelRoleChoice,
  ThinkingLevel,
} from "@rakazo/contracts";
import { canonicalPiProviderId } from "@rakazo/contracts";
import { isKoalaPersonStartedRun } from "@rakazo/core";
import type {
  ChatConnectionState,
  ChatModelDeps,
  ChatModelScope,
} from "./koala-chat-model-catalog.js";
import {
  loadChatModelConnections,
  logChatModelError,
  nearestChatThinkingLevel,
} from "./koala-chat-model-catalog.js";
import { isModelProviderAllowed } from "./model-provider-policy.js";
import type { ModelChoice, ModelCredential } from "./models/model-selection.js";
import { runModelChoice } from "./models/model-selection.js";

export { loadChatModelConnections, nearestChatThinkingLevel } from "./koala-chat-model-catalog.js";
export class ChatModelUnavailableError extends Error {}
export function chatModelWhere(scope: ChatModelScope, target: ChatModelTarget) {
  return {
    userId: scope.userId,
    spaceId: scope.spaceId,
    ...("botId" in target ? { botId: target.botId } : { groupId: target.groupId }),
  };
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
  const available = states ?? (await loadChatModelConnections(deps, scope)).states;
  const state = choice.credentialId ? available.get(choice.credentialId) : undefined;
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

/** Reading the menu preserves the choice until its owner explicitly changes it. */
export async function readChatModelPreference(
  deps: ChatModelDeps,
  scope: ChatModelScope,
  target: ChatModelTarget,
  states?: ReadonlyMap<string, ChatConnectionState>,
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
  const available = states ?? (await loadChatModelConnections(deps, scope)).states;
  const model = matchingModel(
    row.credentialId ? available.get(row.credentialId) : undefined,
    saved,
  );
  if (!model) return { ...empty, choice: saved, available: false, unavailableModel: saved.name };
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
  const { run, groupId, fromUser } = input;
  // Group handoffs also inherit the owner's choice after a routine or webhook.
  return (
    (isKoalaPersonStartedRun(run.trigger, fromUser) ||
      Boolean(groupId && run.trigger === "follow_up")) &&
    !run.modelPinned
  );
}
/** Runtime is strictly read-only. Catalog misses and errors preserve the stored preference. */
export async function resolveChatModelPreference(
  deps: ChatModelDeps,
  input: ChatRunModelInput,
): Promise<
  ModelChoice & { credentialId?: string; credential?: ModelCredential; unavailableReason?: string }
> {
  const original = runModelChoice(input.run, input.bot);
  if (!chatRunUsesPreference(input)) return original;
  const { run, groupId } = input;
  const row = await deps.prisma.chatModelPreference
    .findFirst({
      where: chatModelWhere(run, groupId ? { groupId } : { botId: run.botId }),
    })
    .catch((error: unknown) => {
      logChatModelError(error);
      throw new ChatModelUnavailableError(
        "Impossibile leggere la scelta del modello per questa chat.",
      );
    });
  if (!row) return original;
  if (!row.provider || !row.modelId) {
    // Older releases cleared the IDs when opening the menu and kept only the display name.
    return {
      modelProvider: row.provider,
      modelId: row.modelId,
      thinkingLevel: null,
      unavailableReason: `La scelta salvata (${row.unavailableModel ?? "modello sconosciuto"}) richiede una nuova selezione.`,
    };
  }
  const choice = {
    provider: row.provider,
    modelId: row.modelId,
    credentialId: row.credentialId ?? undefined,
    thinkingLevel: row.thinkingLevel as ThinkingLevel | null,
  };
  const selected = {
    modelProvider: row.provider,
    modelId: row.modelId,
    thinkingLevel: row.thinkingLevel,
    credentialId: row.credentialId ?? undefined,
  };
  if (!isModelProviderAllowed(row.provider))
    return { ...selected, unavailableReason: "Il fornitore non è ammesso." };
  try {
    const { states } = await loadChatModelConnections(deps, run);
    const model = matchingModel(
      row.credentialId ? states.get(row.credentialId) : undefined,
      choice,
    );
    if (!model)
      return { ...selected, unavailableReason: "Il modello aziendale scelto non è disponibile." };
    return {
      ...selected,
      thinkingLevel: nearestChatThinkingLevel(row.thinkingLevel, model.thinkingLevels),
      credentialId: model.credentialId,
    };
  } catch (error) {
    logChatModelError(error);
    return {
      ...selected,
      unavailableReason: "Impossibile verificare la connessione per il modello scelto.",
    };
  }
}
