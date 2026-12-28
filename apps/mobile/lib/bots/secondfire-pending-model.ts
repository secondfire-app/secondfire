import type { Bot, ThinkingLevel } from "@secondfire/contracts";

type Selected = { provider: string; modelId: string; credentialId?: string | null };

/** The model picked on the settings screen but not saved yet, as `bots/update` takes it. */
export function pendingModel(
  bot: Bot,
  shown: {
    selected: Selected | null | undefined;
    thinkingLevel: string;
    /** False while the model reads load, or where the Space chooses the model. */
    editable: boolean;
  },
) {
  if (!shown.editable) return null;
  const model = {
    modelProvider: shown.selected?.provider ?? null,
    modelId: shown.selected?.modelId ?? null,
    modelCredentialId: shown.selected?.credentialId ?? null,
  };
  const changed =
    model.modelProvider !== (bot.modelProvider ?? null) ||
    model.modelId !== (bot.modelId ?? null) ||
    model.modelCredentialId !== (bot.modelCredentialId ?? null);
  return changed
    ? { ...model, thinkingLevel: (shown.thinkingLevel || null) as ThinkingLevel | null }
    : null;
}
