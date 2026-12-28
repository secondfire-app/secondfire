import type { ModelCatalogEntry } from "@secondfire/contracts";
import { retiringOpenAIModel } from "@secondfire/contracts";
import { ClientError, SAVED_MODEL_UNAVAILABLE } from "@secondfire/core";

export function assertNewModel(provider: string, model?: string | null) {
  if (model && retiringOpenAIModel(provider, model))
    throw new ClientError("BAD_REQUEST", SAVED_MODEL_UNAVAILABLE);
}

// Keep the warning on the provider's remaining cards, never return a selectable retired row.
export function selectableModels(entries: ModelCatalogEntry[]) {
  const names = entries
    .filter((entry) => retiringOpenAIModel(entry.provider, entry.id))
    .map((entry) => entry.label);
  if (!names.length) return entries;
  return entries
    .filter((entry) => !retiringOpenAIModel(entry.provider, entry.id))
    .map((entry) => (entry.provider === "openai" ? { ...entry, retiringModels: names } : entry));
}
