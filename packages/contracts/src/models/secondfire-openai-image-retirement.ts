// https://developers.openai.com/api/docs/deprecations read on 2027-01-02.
// Fine-tuned ids follow their base model on that page; only the listed ids are matched here.

const SUNBURST_26 = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"] as const;
const SUNBURST_25 = ["gpt-image-2.5-sunburst", "gpt-image-2.5-flare"] as const;

/** Official replacements. The first is the one a saved choice is asked to confirm. */
type ImageShutdown = {
  shutdownAt: number;
  replacements: readonly [string, string];
};

const SHUTDOWNS: Record<string, ImageShutdown> = {
  "gpt-image-2": { shutdownAt: Date.UTC(2027, 1, 10), replacements: SUNBURST_26 },
  "gpt-image-2-2026-04-21": { shutdownAt: Date.UTC(2027, 1, 10), replacements: SUNBURST_26 },
  "gpt-image-1-mini": { shutdownAt: Date.UTC(2026, 11, 1), replacements: SUNBURST_26 },
  "gpt-image-1.5": { shutdownAt: Date.UTC(2026, 11, 1), replacements: SUNBURST_26 },
  "gpt-image-1.5-2025-12-16": { shutdownAt: Date.UTC(2026, 11, 1), replacements: SUNBURST_26 },
  "chatgpt-image-latest": { shutdownAt: Date.UTC(2026, 11, 1), replacements: SUNBURST_26 },
  "gpt-image-1": { shutdownAt: Date.UTC(2026, 9, 23), replacements: SUNBURST_25 },
  // The deprecation table points at the image guide. That guide says new work uses GPT Image 2.6.
  "dall-e-2": { shutdownAt: Date.UTC(2026, 4, 12), replacements: SUNBURST_26 },
  "dall-e-3": { shutdownAt: Date.UTC(2026, 4, 12), replacements: SUNBURST_26 },
};

const LABELS: Record<string, string> = {
  "gpt-image-1": "GPT Image 1",
  "gpt-image-1-mini": "GPT Image 1 Mini",
  "gpt-image-2": "GPT Image 2",
  "gpt-image-2-2026-04-21": "GPT Image 2",
};

export type OpenAIImageRetirement = ImageShutdown;

/** What the settings screen shows for a saved image model. The saved id is not changed. */
export type ImageModelRetirement = {
  modelId: string;
  replacementId: string;
  alternateId: string;
  retired: boolean;
};

function bareImageModel(model: string) {
  const trimmed = model.trim();
  return trimmed.startsWith("openai/") ? trimmed.slice("openai/".length) : trimmed;
}

/** OpenRouter's confirmed 2.6 slugs keep the prefix. Unconfirmed slugs stay the official OpenAI id. */
function quotedReplacement(model: string, id: string) {
  return model.trim().startsWith("openai/") && id.startsWith("gpt-image-2.6-") ? `openai/${id}` : id;
}

export function openAIImageRetirement(model: string): OpenAIImageRetirement | undefined {
  return SHUTDOWNS[bareImageModel(model)];
}

export function retiredOpenAIImageModel(model: string, now = Date.now()) {
  const row = openAIImageRetirement(model);
  return row && now >= row.shutdownAt ? row : undefined;
}

export function knownOpenAIImageLabel(modelId: string) {
  return LABELS[bareImageModel(modelId)];
}

function retirementChoice(modelId: string, now: number): ImageModelRetirement | undefined {
  const trimmed = modelId.trim();
  const row = openAIImageRetirement(trimmed);
  if (!trimmed || !row) return undefined;
  return {
    modelId: trimmed,
    replacementId: quotedReplacement(trimmed, row.replacements[0]),
    alternateId: quotedReplacement(trimmed, row.replacements[1]),
    retired: now >= row.shutdownAt,
  };
}

/** A saved OpenAI or OpenRouter image model that the deprecation page lists. */
export function imageModelRetirement(provider: string, modelId: string, now = Date.now()) {
  const trimmed = modelId.trim();
  const listed =
    provider === "openai" || (provider === "openrouter" && trimmed.startsWith("openai/"));
  return listed ? retirementChoice(trimmed, now) : undefined;
}

/** A model id typed by hand, including a dated snapshot. Saving it is left to the owner. */
export function handwrittenImageRetirement(modelId: string, now = Date.now()) {
  return retirementChoice(modelId, now);
}

export function retiredOpenAIImageMessage(model: string, row: OpenAIImageRetirement) {
  const name = model.trim();
  const first = quotedReplacement(name, row.replacements[0]);
  const second = quotedReplacement(name, row.replacements[1]);
  return `${name} is no longer available. Choose ${first} or ${second}.`;
}
