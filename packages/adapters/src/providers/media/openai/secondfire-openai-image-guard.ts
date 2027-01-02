import {
  retiredOpenAIImageMessage,
  retiredOpenAIImageModel,
} from "@secondfire/contracts";

const OPENAI_HOST = "api.openai.com";

/** The request never left. The message names the models the deprecation page says to choose. */
export class RetiredOpenAIImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetiredOpenAIImageError";
  }
}

function targetsOpenAI(baseUrl: string | undefined) {
  if (!baseUrl) return true;
  try {
    return new URL(baseUrl).hostname === OPENAI_HOST;
  } catch {
    return false;
  }
}

/**
 * A retired image id aimed at OpenAI's host. A handwritten id on another server is left alone:
 * that server's name is not OpenAI's shutdown list.
 */
export function retiredOpenAIImageRefusal(
  model: string,
  target: { baseUrl?: string },
  now = Date.now(),
) {
  if (!targetsOpenAI(target.baseUrl)) return undefined;
  const row = retiredOpenAIImageModel(model, now);
  return row ? retiredOpenAIImageMessage(model, row) : undefined;
}

/** OpenRouter ids we know are OpenAI's, on OpenRouter's own host. A custom base URL is not. */
export function retiredOpenRouterImageRefusal(model: string, baseUrl?: string, now = Date.now()) {
  if (baseUrl || !model.startsWith("openai/")) return undefined;
  const row = retiredOpenAIImageModel(model, now);
  return row ? retiredOpenAIImageMessage(model, row) : undefined;
}
