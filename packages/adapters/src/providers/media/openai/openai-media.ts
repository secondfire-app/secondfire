import type {
  AdapterContext,
  GeneratedMedia,
  MediaGenerationInput,
  MediaGenerationProvider,
  MediaVideoJob,
} from "@secondfire/adapter-kit";
import { MediaGenerationError } from "@secondfire/adapter-kit";
import { retiredOpenAIImageModel } from "@secondfire/contracts";
import {
  checkMediaModelId,
  imageDataUrl,
  mediaBaseUrl,
  requestImagesApiImage,
} from "../../../media/images-api.js";
import { UNKNOWN_MODEL_PRICES } from "../../../media/media-generation-provider.js";
import type { ResolveHostname } from "../../../web/web-ssrf.js";
import {
  RetiredOpenAIImageError,
  retiredOpenAIImageRefusal,
} from "./secondfire-openai-image-guard.js"; // SECONDFIRE: image-models

const API = "https://api.openai.com/v1";
/**
 * Per model: the most one image costs when quality and size are left unset, and the token rates
 * usage is billed at, in micro-dollars (token rates are per token, the same as dollars per
 * million). The ceiling is the dearest published output row, rounded to the nearest thousand.
 * For GPT Image 2.5 and 2.6 that row is max quality at 1024×1024 ($0.21072). GPT Image 2's high
 * square row is the same token count. Models without token usage are charged their image price.
 * https://developers.openai.com/api/docs/guides/image-generation#calculating-costs
 */
const TOKEN_26 = { imageMicros: 211_000, textToken: 5, imageToken: 8, outputToken: 30 };
const MODELS = new Map<
  string,
  { imageMicros: number; textToken?: number; imageToken?: number; outputToken?: number }
>([
  ["gpt-image-2.6-sunburst", TOKEN_26],
  ["gpt-image-2.6-flare", TOKEN_26],
  ["gpt-image-2.5-sunburst", TOKEN_26],
  ["gpt-image-2.5-flare", TOKEN_26],
  ["gpt-image-2", TOKEN_26],
  ["gpt-image-2-2026-04-21", TOKEN_26],
  ["gpt-image-1", { imageMicros: 250_000, textToken: 5, imageToken: 10, outputToken: 40 }],
  ["gpt-image-1-mini", { imageMicros: 52_000, textToken: 2, imageToken: 2.5, outputToken: 8 }],
  ["dall-e-3", { imageMicros: 40_000 }],
  ["dall-e-2", { imageMicros: 20_000 }],
]);

/** The image models a key's picker offers, newest first. The first is the default. */
export const OPENAI_IMAGE_MODELS = [
  { id: "gpt-image-2.6-sunburst", label: "GPT Image 2.6 Sunburst" },
  { id: "gpt-image-2.6-flare", label: "GPT Image 2.6 Flare" },
  { id: "gpt-image-2.5-sunburst", label: "GPT Image 2.5 Sunburst" },
  { id: "gpt-image-2.5-flare", label: "GPT Image 2.5 Flare" },
  { id: "gpt-image-2", label: "GPT Image 2" },
] as const;

/** Models still offered. A shutdown id drops out of the list and stays only where it was saved. */
export function openAIImageModels(now = Date.now()) {
  return OPENAI_IMAGE_MODELS.filter((model) => !retiredOpenAIImageModel(model.id, now));
}

/**
 * The Images API (`POST /images/generations`, and `POST /images/edits` for pictures to edit).
 * Servers that speak the same API work through the base URL. It has no video.
 */
export class OpenAIMediaGenerationProvider implements MediaGenerationProvider {
  readonly id;
  readonly capabilities;
  readonly prices;
  readonly pricesListed;
  private readonly rates;
  private readonly baseUrl: string;
  constructor(
    private readonly options: {
      apiKey: string;
      imageModel: string;
      baseUrl?: string;
      gatewayFetch?: typeof fetch;
      fetch?: typeof fetch;
      resolveHostname?: ResolveHostname;
    },
  ) {
    this.id = options.gatewayFetch ? "openai-compatible" : "openai";
    this.baseUrl = mediaBaseUrl(options.baseUrl ?? API);
    if (!options.gatewayFetch) checkMediaModelId(options.imageModel);
    // DALL·E edits only take uploaded files, not the JSON this adapter sends.
    this.capabilities = {
      images: true,
      video: false,
      offline: false,
      imageEdits: Boolean(options.gatewayFetch) || !options.imageModel.startsWith("dall-e"),
    };
    // An alias on someone else's server says nothing about the price it charges.
    this.rates = options.gatewayFetch ? undefined : MODELS.get(options.imageModel);
    this.prices = {
      imageMicros: this.rates?.imageMicros ?? UNKNOWN_MODEL_PRICES.imageMicros,
      videoMicros: 0,
    };
    this.pricesListed = { image: Boolean(this.rates), video: false };
  }
  generateImage(input: MediaGenerationInput, context: AdapterContext): Promise<GeneratedMedia> {
    const refused = retiredOpenAIImageRefusal(this.options.imageModel, this.options); // SECONDFIRE: image-models
    if (refused) return Promise.reject(new RetiredOpenAIImageError(refused)); // SECONDFIRE: image-models
    const images = input.images ?? [];
    if (images.length && !this.capabilities.imageEdits)
      return Promise.reject(new MediaGenerationError("unsupported"));
    return requestImagesApiImage(
      {
        ...this.options,
        endpoint: `${this.baseUrl}/images/${images.length ? "edits" : "generations"}`,
        model: this.options.imageModel,
        prompt: input.prompt,
        ...(images.length
          ? { extraBody: { images: images.map((image) => ({ image_url: imageDataUrl(image) })) } }
          : {}),
        costMicros: (usage) => {
          const rates = this.rates;
          const imageTokens = usage.input_tokens_details?.image_tokens;
          // A partial or inconsistent count would misprice the picture, so it is then charged at
          // its saved price.
          if (
            !rates?.outputToken ||
            usage.input_tokens === undefined ||
            usage.output_tokens === undefined ||
            // Pictures sent always count, so none counted is a count left out.
            (images.length && !imageTokens) ||
            (imageTokens ?? 0) > usage.input_tokens
          )
            return undefined;
          return Math.round(
            (usage.input_tokens - (imageTokens ?? 0)) * (rates.textToken ?? 0) +
              (imageTokens ?? 0) * (rates.imageToken ?? 0) +
              usage.output_tokens * rates.outputToken,
          );
        },
      },
      context,
    );
  }
  async generateVideo(): Promise<MediaVideoJob> {
    throw new MediaGenerationError("unsupported");
  }
  async pollVideo(): Promise<MediaVideoJob> {
    throw new MediaGenerationError("unsupported");
  }
}
