import type { Api, Model, MutableModels } from "@earendil-works/pi-ai";
import saved from "./secondfire-saved-models.json" with { type: "json" };

// Keep the endpoint, limits and price for retired chat cards without offering them to new users.
const previous: Record<string, Model<Api>[]> = saved as Record<string, Model<Api>[]>;
const savedIds = new Set(
  Object.values(previous)
    .flat()
    .map(({ provider, id }) => `${provider}:${id}`),
);

export function savedModelOnly(provider: string, id: string) {
  return savedIds.has(`${provider}:${id}`);
}

// Google routes 3.5 Flash to 3.6 Flash at the same rates.
// https://ai.google.dev/gemini-api/docs/deprecations
const flash = new Set([
  "gemini-2.5-pro",
  "gemini-3.5-flash",
  "gemini-3.6-flash",
  "gemini-3.7-flash",
  "gemini-3.8-flash",
  "gemini-flash-latest",
]);

function corrected(model: Model<Api>): Model<Api> {
  // https://developers.openai.com/api/docs/models/gpt-6.3-astra
  if (model.id === "gpt-6.3-astra") {
    if (model.provider === "openai") return { ...model, contextWindow: 1_050_000 };
    if (model.provider === "openai-codex")
      return { ...model, thinkingLevelMap: { ...model.thinkingLevelMap, minimal: null } };
  }
  // https://ai.google.dev/gemini-api/docs/pricing — Pi already lists January's rates.
  if (
    model.provider === "google" &&
    (flash.has(model.id) || model.id === "gemini-robotics-er-2-preview")
  ) {
    const december =
      model.id === "gemini-robotics-er-2-preview"
        ? { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 0 }
        : { input: 0.75, output: 3.75, cacheRead: 0.075, cacheWrite: 0 };
    return {
      ...model,
      get cost() {
        return Date.now() < Date.UTC(2027, 0, 1) ? december : model.cost;
      },
    };
  }
  return model;
}

export function applyCatalogCorrections(models: MutableModels) {
  for (const id of [...Object.keys(previous), "openai-codex", "google"]) {
    const provider = models.getProvider?.(id);
    if (!provider) continue;
    const current = provider.getModels();
    const added = (previous[id] ?? []).filter(
      (entry) => !current.some((item) => item.id === entry.id),
    );
    const cards = [...current.map(corrected), ...added];
    models.setProvider({
      ...provider,
      getModels: () => cards,
      getAllModels: () => [
        ...(provider.getAllModels?.() ?? current).map((entry) =>
          entry.type === "chat" ? corrected(entry) : entry,
        ),
        ...added,
      ],
    });
  }
}
