import type { OfficialImageServer, OpenAIImageRetirement } from "@secondfire/contracts";
import {
  officialImageServer,
  openAIImageRetirement,
  retiredOpenAIImageMessage,
  retiredOpenAIImageModel,
} from "@secondfire/contracts";

export type { OfficialImageServer };

/** High at 1024×1024 is the shared published row for GPT Image 2, 2.5 and 2.6 (1,756 output tokens). */
export const OPENAI_IMAGE_SQUARE = "1024x1024";
export const OPENAI_IMAGE_QUALITY = "high";
/**
 * Output at that row ($30 / 1M) plus the 4,000 characters the product accepts ($5 / 1M), counted
 * as one token per character. OpenAI does not publish a prompt-token maximum or an input-image
 * token maximum, so the character count is our cap, not a number from the price table.
 */
export const OPENAI_IMAGE_HOLD_MICROS = 1_756 * 30 + 4_000 * 5;

const PINNED_IMAGE_IDS = new Set([
  "gpt-image-2",
  "gpt-image-2-2026-04-21",
  "gpt-image-2.5-sunburst",
  "gpt-image-2.5-flare",
  "gpt-image-2.6-sunburst",
  "gpt-image-2.6-flare",
]);

/** The request never left, or OpenAI refused the model. The message names what to choose. */
export class RetiredOpenAIImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetiredOpenAIImageError";
  }
}

function serverOf(baseUrl: string | undefined, fallback: OfficialImageServer | undefined) {
  return baseUrl ? officialImageServer(baseUrl) : fallback;
}

/** A retired image id aimed at OpenAI or OpenRouter. Any other server is left alone. */
export function retiredOfficialImageRefusal(
  model: string,
  baseUrl: string | undefined,
  fallback: OfficialImageServer | undefined,
  now = Date.now(),
) {
  if (!serverOf(baseUrl, fallback)) return undefined;
  const row = retiredOpenAIImageModel(model, now);
  return row ? retiredOpenAIImageMessage(model, row) : undefined;
}

/**
 * Size and quality for a known OpenAI image model on OpenAI's own host. A compatible server,
 * OpenRouter, and an id outside the published table do not get these fields.
 */
export function pinnedOpenAIImageShape(
  model: string,
  baseUrl: string | undefined,
  gateway: boolean,
): { size: string; quality: string } | undefined {
  if (gateway || !PINNED_IMAGE_IDS.has(model)) return undefined;
  const server = baseUrl ? officialImageServer(baseUrl) : "openai";
  if (server !== "openai") return undefined;
  return { size: OPENAI_IMAGE_SQUARE, quality: OPENAI_IMAGE_QUALITY };
}

/**
 * OpenAI refused a model our clock still allows. Only a not-found answer is remapped: a bad
 * prompt is also an error, and it must stay one. Other servers are not remapped.
 */
export function retiredOpenAIImageHttpError(
  model: string,
  status: number,
  baseUrl: string | undefined,
  fallback: OfficialImageServer | undefined,
  now = Date.now(),
): RetiredOpenAIImageError | undefined {
  if (status !== 404 || !serverOf(baseUrl, fallback)) return undefined;
  const row: OpenAIImageRetirement | undefined = openAIImageRetirement(model);
  if (!row || retiredOpenAIImageModel(model, now)) return undefined;
  return new RetiredOpenAIImageError(retiredOpenAIImageMessage(model, row));
}

/** A line for the server log when the configured image model is on the shutdown list. */
export function retiredImageStartupWarning(
  model: string | undefined,
  baseUrl: string | undefined,
  fallback: OfficialImageServer,
) {
  if (!model || !serverOf(baseUrl, fallback)) return undefined;
  const row = openAIImageRetirement(model);
  if (!row) return undefined;
  const prefix = serverOf(baseUrl, fallback) === "openrouter" ? "openai/" : "";
  const when = new Date(row.shutdownAt).toISOString().slice(0, 10);
  return `${model} shuts down on ${when}. Choose ${prefix}${row.replacements[0]} or ${prefix}${row.replacements[1]}.`;
}
