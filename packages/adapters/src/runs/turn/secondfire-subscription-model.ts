import { createHash } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import { MODEL_UNPRICED_FOR_CREDITS_ERROR, SAVED_MODEL_UNAVAILABLE } from "@rakazo/core";
import { readModelCredential } from "../../models/model-credential-read.js";
import { parseModelSecret } from "../../models/model-secret.js";
import { UnavailableModelForAuthError } from "../../models/model-selection.js";
import { providerCatalogCache } from "../../runtime/pi/models/pi-live-catalog.js";
import {
  hasSubscriptionModelCard,
  isDynamicSubscriptionModel,
} from "../../runtime/pi/models/secondfire-dynamic-catalog.js";

/** A model added by the automatic catalog runs only on a person's own connection. */
export function refuseInstallationFunding(provider: string, modelId: string): void {
  if (isDynamicSubscriptionModel(provider, modelId))
    throw new UnavailableModelForAuthError(MODEL_UNPRICED_FOR_CREDITS_ERROR);
}

/**
 * Stop a personal Claude or Grok run whose model has no card, instead of running it on guessed
 * capabilities. A Grok model that the connection's own live list offers keeps running as before,
 * and so does one whose list cannot be read, because then nothing says it is gone.
 */
export async function requireSubscriptionModelCard(
  secrets: Pick<SecretStore, "load">,
  row: { id: string; ciphertext: string },
  kind: ReturnType<typeof parseModelSecret>["kind"],
  provider: string,
  modelId: string,
  liveLists: Pick<typeof providerCatalogCache, "read"> = providerCatalogCache,
): Promise<void> {
  if (hasSubscriptionModelCard(provider, modelId)) return;
  if (kind === "api_key") {
    const listed = await liveLists.read({
      provider,
      secretId: row.id,
      version: createHash("sha256").update(row.ciphertext).digest("hex"),
      apiKey: async () => {
        const secret = parseModelSecret(
          await readModelCredential(secrets, row.ciphertext, row.id, "probe"),
        );
        return secret.kind === "api_key" ? secret.key : undefined;
      },
    });
    if (!listed || listed.includes(modelId)) return;
  }
  throw new UnavailableModelForAuthError(SAVED_MODEL_UNAVAILABLE);
}
