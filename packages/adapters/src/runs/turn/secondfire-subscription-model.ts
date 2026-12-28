import { MODEL_UNPRICED_FOR_CREDITS_ERROR, SAVED_MODEL_UNAVAILABLE } from "@secondfire/core";
import type { StoredModelSecret } from "../../models/model-secret.js";
import { UnavailableModelForAuthError } from "../../models/model-selection.js";
import { OPENAI_CHATGPT_PROVIDER_ID } from "../../providers/model/openai-chatgpt/provider-id.js";
import {
  hasSubscriptionModelCard,
  isDynamicSubscriptionModel,
} from "../../runtime/pi/models/secondfire-dynamic-catalog.js";

/**
 * ChatGPT app access and models added by the automatic catalog run only on a person's own
 * connection: no installation key or credit stands in for it.
 */
export function refuseInstallationFunding(provider: string, modelId: string): void {
  if (provider === OPENAI_CHATGPT_PROVIDER_ID)
    throw new UnavailableModelForAuthError("Connect that model provider again.");
  if (isDynamicSubscriptionModel(provider, modelId))
    throw new UnavailableModelForAuthError(MODEL_UNPRICED_FOR_CREDITS_ERROR);
}

/**
 * Stop a personal Claude or Grok run whose model has no card, instead of running it on guessed
 * capabilities. Grok on an API key is left alone: it also serves aliases, dated variants and
 * unlisted models that never had a card.
 */
export function requireSubscriptionModelCard(
  kind: StoredModelSecret["kind"],
  provider: string,
  modelId: string,
): void {
  if (hasSubscriptionModelCard(provider, modelId)) return;
  if (provider === "xai" && kind === "api_key") return;
  throw new UnavailableModelForAuthError(SAVED_MODEL_UNAVAILABLE);
}
