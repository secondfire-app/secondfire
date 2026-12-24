import type { ModelProviderDefinition } from "../../../models/model-provider-registry.js";

const name = /*i18n*/ { id: "sfCg1N", message: "ChatGPT subscription (app access)" };

export const openAiChatGptDefinition = {
  displayName: "ChatGPT app access",
  subscriptionName: name.message,
  subscriptionNameId: name.id,
  recommendedModel: "gpt-6.2-sol",
  reviewModel: "gpt-6-luna",
  subscriptionModel: { id: "gpt-6.2-sol", thinkingLevel: "low" },
  signIn: {
    mode: "auth-url",
    loginLabel: "Sign in with ChatGPT",
    hint: "ChatGPT Plus/Pro, preview",
    billing:
      "Uses your ChatGPT Plus or Pro plan through OpenAI's access for apps. Secondfire does not pay.",
  },
} satisfies ModelProviderDefinition;
