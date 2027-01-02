import type { OfficialImageServer, OpenAIImageRetirement } from "@secondfire/contracts";
import {
  officialImageServer,
  openAIImageRetirement,
  retiredOpenAIImageMessage,
  retiredOpenAIImageModel,
} from "@secondfire/contracts";
import { imageByteDimensions } from "../../../media/image-dimensions.js";

export type { OfficialImageServer };

/** The three sizes the price table publishes. A larger rectangle can cost fewer output tokens. */
export const OPENAI_IMAGE_SQUARE = "1024x1024";
export const OPENAI_IMAGE_PORTRAIT = "1024x1536";
export const OPENAI_IMAGE_LANDSCAPE = "1536x1024";
const OUTPUT_MICROS = 30;
const TEXT_MICROS = 5;
const TEXT_CAP = 4_000;
/**
 * Output at the chosen quality's 1024×1024 row ($30 / 1M) plus the 4,000 characters the product
 * accepts ($5 / 1M), counted as one token per character. OpenAI does not publish a prompt-token
 * maximum or an input-image token maximum, so the character count is our cap. The chosen rows
 * each publish 1,756 square output tokens, so this shared ceiling is that number.
 */
export const OPENAI_IMAGE_HOLD_MICROS = 1_756 * OUTPUT_MICROS + TEXT_CAP * TEXT_MICROS;
/**
 * What a current model can bill when size and quality are not sent. GPT Image 2 at high and
 * 1024×1024 is 7,024 output tokens. With the text cap that is 230,720, so 231,000 covers it.
 */
export const OPENAI_IMAGE_UNPINNED_MICROS = 231_000;
/**
 * What one picture sent in used to hold. OpenAI publishes no input-image token maximum, and says
 * an edit can use more input tokens, so the output ceiling is not reused for those pictures.
 */
export const OPENAI_IMAGE_INPUT_MICROS = 211_000;
/** The first moment of 10 February 2027 UTC. A connection created then has never used GPT Image 2. */
export const OPENAI_IMAGE_NEW_CONNECTION_AT = Date.UTC(2027, 1, 10);

export type OpenAIImageOrientation = "square" | "portrait" | "landscape";

type ImageRow = {
  quality: "medium" | "high";
  /** Output tokens at 1024×1024 for this model's pinned quality. */
  squareTokens: number;
  /** Output tokens at 1024×1536 or 1536×1024 for the same quality. */
  rectangularTokens: number;
};

/** One published row per model. GPT Image 2 has no max tier; high there is 7,024 tokens. */
const IMAGE_ROWS: Record<string, ImageRow> = {
  "gpt-image-2": { quality: "medium", squareTokens: 1_756, rectangularTokens: 1_372 },
  "gpt-image-2-2026-04-21": { quality: "medium", squareTokens: 1_756, rectangularTokens: 1_372 },
  "gpt-image-2.5-sunburst": { quality: "high", squareTokens: 1_756, rectangularTokens: 1_372 },
  "gpt-image-2.5-flare": { quality: "high", squareTokens: 1_756, rectangularTokens: 1_372 },
  "gpt-image-2.6-sunburst": { quality: "high", squareTokens: 1_756, rectangularTokens: 1_372 },
  "gpt-image-2.6-flare": { quality: "high", squareTokens: 1_756, rectangularTokens: 1_372 },
};

const ORIENTATION_RATIOS: Array<[OpenAIImageOrientation, number]> = [
  ["square", 1],
  ["portrait", 1024 / 1536],
  ["landscape", 1536 / 1024],
];

function bareImageModel(model: string) {
  return model.startsWith("openai/") ? model.slice("openai/".length) : model;
}

function imageRow(model: string): ImageRow | undefined {
  return IMAGE_ROWS[bareImageModel(model)];
}

/** Published output tokens for this model's pinned quality, or undefined outside the table. */
export function openAIImageOutputTokens(
  model: string,
): { square: number; rectangular: number; quality: ImageRow["quality"] } | undefined {
  const row = imageRow(model);
  if (!row) return undefined;
  return { square: row.squareTokens, rectangular: row.rectangularTokens, quality: row.quality };
}

/** The square-row ceiling for this model, or undefined when the id is not in the table above. */
export function openAIImageHoldMicros(model: string): number | undefined {
  const tokens = openAIImageOutputTokens(model);
  if (!tokens) return undefined;
  return tokens.square * OUTPUT_MICROS + TEXT_CAP * TEXT_MICROS;
}

/**
 * The square-row hold on OpenAI's or OpenRouter's own host. Any other address omits size and
 * quality, so a current model holds the dearest published row instead. A gateway does not use
 * this: it never claims the table.
 */
export function openAIImageChargeMicros(
  model: string,
  baseUrl: string | undefined,
  fallback: OfficialImageServer | undefined,
): number | undefined {
  const row = openAIImageHoldMicros(model);
  if (row === undefined) return undefined;
  const server = baseUrl ? officialImageServer(baseUrl) : fallback;
  if (server === "openai" || server === "openrouter") return row;
  return OPENAI_IMAGE_UNPINNED_MICROS;
}

/**
 * The output ceiling, plus each input picture at its own quota when the model sets one. A model
 * without that quota keeps the older rule: every picture sent in costs at most one more output.
 */
export function heldImageMicros(
  prices: { imageMicros: number; inputImageMicros?: number },
  inputImages: number,
): number {
  const pictures = Number.isFinite(inputImages) ? Math.max(0, inputImages) : 0;
  if (prices.inputImageMicros === undefined) return prices.imageMicros * (1 + pictures);
  return prices.imageMicros + prices.inputImageMicros * pictures;
}

/** The field `generate_image` may set. Anything else is ignored, so a bad value still makes an image. */
export function pinnedImageOrientation(args: {
  orientation?: unknown;
}): { orientation: OpenAIImageOrientation } | undefined {
  const value = args.orientation;
  if (value === "square" || value === "portrait" || value === "landscape")
    return { orientation: value };
  return undefined;
}

/** Closest of the three priced shapes. An exact tie keeps the earlier one, which is the square. */
export function nearestOpenAIImageOrientation(
  width: number,
  height: number,
): OpenAIImageOrientation {
  const ratio = width / height;
  let best: OpenAIImageOrientation = "square";
  let gap = Number.POSITIVE_INFINITY;
  for (const [name, target] of ORIENTATION_RATIOS) {
    const next = Math.abs(ratio - target);
    if (next < gap) {
      gap = next;
      best = name;
    }
  }
  return best;
}

/**
 * An explicit field wins. A new image with none is square. An edit with none follows the first
 * picture when its header can be read, and is square when it cannot.
 */
export function resolveOpenAIImageOrientation(
  requested: string | undefined,
  image: { bytes: Uint8Array; mimeType: string } | undefined,
): OpenAIImageOrientation {
  const chosen = pinnedImageOrientation({ orientation: requested })?.orientation;
  if (chosen) return chosen;
  if (!image) return "square";
  const dimensions = imageByteDimensions(image.bytes, image.mimeType);
  if (!dimensions) return "square";
  return nearestOpenAIImageOrientation(dimensions[0], dimensions[1]);
}

function openAIImageSize(orientation: OpenAIImageOrientation) {
  if (orientation === "portrait") return OPENAI_IMAGE_PORTRAIT;
  if (orientation === "landscape") return OPENAI_IMAGE_LANDSCAPE;
  return OPENAI_IMAGE_SQUARE;
}

/**
 * OpenRouter's cards list these ratios and not a pixel size. The guide shapes a bare ratio to a
 * 1536px long edge, and 1:1 to 1024×1024, which are the three priced sizes.
 */
function openAIImageAspect(orientation: OpenAIImageOrientation): "1:1" | "2:3" | "3:2" {
  if (orientation === "portrait") return "2:3";
  if (orientation === "landscape") return "3:2";
  return "1:1";
}

/**
 * Nothing saved on a connection created on or after 10 February 2027 starts on 2.6 Sunburst.
 * An older connection, a missing date, and any other provider keep the list default.
 */
export function unsavedOpenAIImageDefault(
  provider: string,
  createdAt: Date | null | undefined,
): string | undefined {
  if (provider !== "openai" && provider !== "openrouter") return undefined;
  const time = createdAt instanceof Date ? createdAt.getTime() : Number.NaN;
  if (!Number.isFinite(time) || time < OPENAI_IMAGE_NEW_CONNECTION_AT) return undefined;
  const id = "gpt-image-2.6-sunburst";
  return provider === "openrouter" ? `openai/${id}` : id;
}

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
 * Size and quality for a known model on OpenAI's host. OpenRouter's own host gets the same
 * quality and the ratio its cards list, which the guide maps onto those sizes. A compatible
 * server, a gateway, and an id outside the published table do not get these fields.
 */
export function pinnedOpenAIImageShape(
  model: string,
  baseUrl: string | undefined,
  gateway: boolean,
  orientation: OpenAIImageOrientation = "square",
  fallback: OfficialImageServer = "openai",
): { size: string; quality: string } | { aspect_ratio: string; quality: string } | undefined {
  const row = imageRow(model);
  if (gateway || !row) return undefined;
  const server = baseUrl ? officialImageServer(baseUrl) : fallback;
  if (server === "openrouter")
    return { aspect_ratio: openAIImageAspect(orientation), quality: row.quality };
  if (server !== "openai") return undefined;
  return { size: openAIImageSize(orientation), quality: row.quality };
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
