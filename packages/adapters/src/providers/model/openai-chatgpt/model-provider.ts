import type { Api, Model, MutableModels, Provider, StreamOptions } from "@earendil-works/pi-ai";
import { createProvider } from "@earendil-works/pi-ai";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { OPENAI_MODELS } from "@earendil-works/pi-ai/providers/openai.models";
import { OPENAI_CHATGPT_PROVIDER_ID } from "./provider-id.js";
import { chatGptPlanRequest } from "./request.js";
import { chatGptPlanOAuth } from "./sign-in.js";

const BASE_URL = "https://api.openai.com/v1";

/**
 * Cards for the models that take their tools as input items, the only way this access accepts
 * them. The account's own list then decides which of them it can call.
 */
function cards(): Model<"openai-responses">[] {
  return (Object.values(OPENAI_MODELS) as Model<"openai-responses">[])
    .filter((model) => model.compat?.supportsAdditionalTools)
    .map((model) => ({
      ...model,
      provider: OPENAI_CHATGPT_PROVIDER_ID,
      baseUrl: BASE_URL,
      compat: {
        ...model.compat,
        supportsToolSearch: false,
        supportsMidConvoEffort: false,
        supportsMaxOutputTokens: false,
        supportsExplicitPromptCacheMode: false,
        supportsLongCacheRetention: false,
      },
    }));
}

function guarded<T extends StreamOptions>(options: T | undefined): T {
  return {
    ...options,
    onPayload: async (payload: unknown, model: Model<Api>) => {
      // This access is a person's own sign-in. An API key would bill someone else.
      if (options?.apiKey?.startsWith("sk-"))
        throw new Error("ChatGPT subscription sign-in is required for this provider.");
      return chatGptPlanRequest((await options?.onPayload?.(payload, model)) ?? payload);
    },
  } as T;
}

function openAiChatGptProvider(): Provider {
  const api = openAIResponsesApi();
  return createProvider({
    id: OPENAI_CHATGPT_PROVIDER_ID,
    name: "ChatGPT app access",
    baseUrl: BASE_URL,
    // No key of any kind, so a missing sign-in can never fall back to the installation's.
    auth: { oauth: chatGptPlanOAuth() },
    models: cards(),
    api: {
      stream: (model, context, options) => api.stream(model, context, guarded(options)),
      streamSimple: (model, context, options) => api.streamSimple(model, context, guarded(options)),
    },
  });
}

export function registerOpenAiChatGptModelProvider(models: MutableModels): MutableModels {
  models.setProvider?.(openAiChatGptProvider());
  return models;
}
