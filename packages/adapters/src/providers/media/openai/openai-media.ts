import type {
  AdapterContext,
  GeneratedMedia,
  MediaGenerationInput,
  MediaGenerationProvider,
  MediaVideoJob,
} from "@secondfire/adapter-kit";
import { MediaGenerationError } from "@secondfire/adapter-kit";
import { retiredOpenAIImageModel } from "@secondfire/contracts"; // SECONDFIRE: image-models
import {
  checkMediaModelId,
  imageDataUrl,
  mediaBaseUrl,
  requestImagesApiImage,
} from "../../../media/images-api.js";
import { UNKNOWN_MODEL_PRICES } from "../../../media/media-generation-provider.js";
import {
  OPENAI_IMAGE_INPUT_MICROS,
  openAIImageChargeMicros,
  openAIImageHoldMicros,
  pinnedOpenAIImageShape,
  RetiredOpenAIImageError,
  resolveOpenAIImageOrientation,
  retiredOfficialImageRefusal,
  retiredOpenAIImageHttpError,
} from "../../../media/secondfire-openai-image-guard.js"; // SECONDFIRE: image-models
import type { ResolveHostname } from "../../../web/web-ssrf.js";

const API = "https://api.openai.com/v1";
/**
 * Per model, in micro-dollars (token rates are per token, the same as dollars per million).
 * GPT Image 2, 2.5 and 2.6 share the published rates: text $5, image input $8, output $30 per
 * million. Each id holds the 1024×1024 output tokens of its own quality: medium for GPT Image 2
 * and its snapshot (high there is 7,024 tokens), high for 2.5 and 2.6. The two rectangular sizes
 * publish fewer output tokens, so the square row still covers them. The hold adds the
 * 4,000-character prompt cap at the text rate. A host that is not OpenAI's omits size and quality,
 * so a current model holds 231,000 there. Each picture sent in keeps a separate 211,000.
 * Models without token usage keep their image price.
 * https://developers.openai.com/api/docs/guides/image-generation#calculating-costs
 */
// SECONDFIRE: image-models
type ImageRates = {
  imageMicros: number;
  inputImageMicros?: number;
  textToken?: number;
  imageToken?: number;
  outputToken?: number;
};
function currentImageRates(model: string): ImageRates {
  const imageMicros = openAIImageHoldMicros(model);
  if (imageMicros === undefined) throw new Error(`No published image row for ${model}`);
  return {
    imageMicros, // SECONDFIRE: image-models
    inputImageMicros: OPENAI_IMAGE_INPUT_MICROS,
    textToken: 5,
    imageToken: 8,
    outputToken: 30,
  };
}
const MODELS = new Map<string, ImageRates>([
  ["gpt-image-2.6-sunburst", currentImageRates("gpt-image-2.6-sunburst")], // SECONDFIRE: image-models
  ["gpt-image-2.6-flare", currentImageRates("gpt-image-2.6-flare")],
  ["gpt-image-2.5-sunburst", currentImageRates("gpt-image-2.5-sunburst")],
  ["gpt-image-2.5-flare", currentImageRates("gpt-image-2.5-flare")],
  ["gpt-image-2", currentImageRates("gpt-image-2")],
  ["gpt-image-2-2026-04-21", currentImageRates("gpt-image-2-2026-04-21")],
  ["gpt-image-1", { imageMicros: 250_000, textToken: 5, imageToken: 10, outputToken: 40 }],
  ["gpt-image-1-mini", { imageMicros: 52_000, textToken: 2, imageToken: 2.5, outputToken: 8 }],
  ["dall-e-3", { imageMicros: 40_000 }],
  ["dall-e-2", { imageMicros: 20_000 }],
]);

/** The image models a key's picker offers, newest first. An unsaved choice stays gpt-image-2. */ // SECONDFIRE: image-models
export const OPENAI_IMAGE_MODELS = [
  { id: "gpt-image-2.6-sunburst", label: "GPT Image 2.6 Sunburst" },
  { id: "gpt-image-2.6-flare", label: "GPT Image 2.6 Flare" },
  { id: "gpt-image-2.5-sunburst", label: "GPT Image 2.5 Sunburst" },
  { id: "gpt-image-2.5-flare", label: "GPT Image 2.5 Flare" },
  { id: "gpt-image-2", label: "GPT Image 2" }, // SECONDFIRE: image-models
] as const;

/** Models still offered. A shutdown id drops out of the list and stays only where it was saved. */ // SECONDFIRE: image-models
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
    const charge = options.gatewayFetch
      ? undefined
      : openAIImageChargeMicros(options.imageModel, options.baseUrl, "openai"); // SECONDFIRE: image-models
    this.prices = {
      imageMicros: charge ?? this.rates?.imageMicros ?? UNKNOWN_MODEL_PRICES.imageMicros, // SECONDFIRE: image-models
      videoMicros: 0,
      ...(this.rates?.inputImageMicros === undefined
        ? {}
        : { inputImageMicros: this.rates.inputImageMicros }), // SECONDFIRE: image-models
    };
    this.pricesListed = { image: Boolean(this.rates), video: false };
  }
  generateImage(input: MediaGenerationInput, context: AdapterContext): Promise<GeneratedMedia> {
    const model = this.options.imageModel;
    // A compatible server is neither blocked nor given OpenAI's size and quality. SECONDFIRE: image-models
    const fallback = this.options.gatewayFetch ? undefined : "openai";
    const refused = retiredOfficialImageRefusal(model, this.options.baseUrl, fallback); // SECONDFIRE: image-models
    if (refused) return Promise.reject(new RetiredOpenAIImageError(refused)); // SECONDFIRE: image-models
    const images = input.images ?? [];
    if (images.length && !this.capabilities.imageEdits)
      return Promise.reject(new MediaGenerationError("unsupported"));
    const shape = pinnedOpenAIImageShape(
      model,
      this.options.baseUrl,
      Boolean(this.options.gatewayFetch),
      resolveOpenAIImageOrientation(input.orientation, input.images?.[0]),
    ); // SECONDFIRE: image-models
    return requestImagesApiImage(
      {
        ...this.options,
        endpoint: `${this.baseUrl}/images/${images.length ? "edits" : "generations"}`,
        model, // SECONDFIRE: image-models
        prompt: input.prompt,
        ...(shape || images.length
          ? {
              extraBody: {
                ...shape,
                ...(images.length
                  ? { images: images.map((image) => ({ image_url: imageDataUrl(image) })) }
                  : {}),
              },
            }
          : {}),
        modelUnavailable: (status) =>
          retiredOpenAIImageHttpError(model, status, this.options.baseUrl, fallback), // SECONDFIRE: image-models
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
