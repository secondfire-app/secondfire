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
  "gpt-image-1.5": "GPT Image 1.5",
  "gpt-image-1.5-2025-12-16": "GPT Image 1.5",
  "chatgpt-image-latest": "ChatGPT image",
  "gpt-image-2": "GPT Image 2",
  "gpt-image-2-2026-04-21": "GPT Image 2",
  "gpt-image-2.5-sunburst": "GPT Image 2.5 Sunburst",
  "gpt-image-2.5-flare": "GPT Image 2.5 Flare",
  "gpt-image-2.6-sunburst": "GPT Image 2.6 Sunburst",
  "gpt-image-2.6-flare": "GPT Image 2.6 Flare",
  "dall-e-2": "DALL·E 2",
  "dall-e-3": "DALL·E 3",
};

/**
 * Official hosts. OpenAI's data-residency guide names `api.openai.com` and the regional labels
 * below. OpenRouter's API host is included because its OpenAI image ids follow the same shutdowns.
 * A missing or lookalike address is not an official server.
 * https://developers.openai.com/api/docs/guides/data-residency read on 2027-01-02.
 */
const OPENAI_REGION_LABELS = new Set(["us", "eu", "au", "in", "jp", "ae", "ca", "sg", "kr", "gb"]);

export type OfficialImageServer = "openai" | "openrouter";

export function officialImageServer(baseUrl: string | undefined): OfficialImageServer | undefined {
  if (!baseUrl) return undefined;
  let host: string;
  try {
    host = new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  if (host === "openrouter.ai" || host === "www.openrouter.ai") return "openrouter";
  if (host === "api.openai.com") return "openai";
  const suffix = ".api.openai.com";
  if (!host.endsWith(suffix)) return undefined;
  const label = host.slice(0, -suffix.length);
  return OPENAI_REGION_LABELS.has(label) ? "openai" : undefined;
}

const PROVIDER_URL = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
} as const;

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

/** A saved OpenRouter id keeps its prefix on every suggested replacement. */
function quotedReplacement(model: string, id: string) {
  const bare = id.startsWith("openai/") ? id.slice("openai/".length) : id;
  return model.trim().startsWith("openai/") ? `openai/${bare}` : bare;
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

/** A saved image model on the official server that provider uses. Another provider is not warned. */
export function imageModelRetirement(provider: string, modelId: string, now = Date.now()) {
  const url = PROVIDER_URL[provider as keyof typeof PROVIDER_URL];
  if (!url || !officialImageServer(url)) return undefined;
  return retirementChoice(modelId, now);
}

/**
 * A model id typed against a server address. The same host check as a request decides the warning.
 * An address that is not OpenAI or OpenRouter produces no warning.
 */
export function handwrittenImageRetirement(
  modelId: string,
  baseUrl: string | undefined,
  now = Date.now(),
) {
  if (!officialImageServer(baseUrl)) return undefined;
  return retirementChoice(modelId, now);
}

function shownImageName(model: string) {
  return knownOpenAIImageLabel(model) ?? bareImageModel(model);
}

export function retiredOpenAIImageMessage(model: string, row: OpenAIImageRetirement) {
  const first = shownImageName(row.replacements[0]);
  const second = shownImageName(row.replacements[1]);
  return `${shownImageName(model)} is no longer available. Choose ${first} or ${second}.`;
}
