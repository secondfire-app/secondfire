import type { ModelCatalogEntry } from "@rakazo/contracts";
import { canonicalPiProviderId, ORGANIZATION_MODEL_CONNECTION_PREFIX } from "@rakazo/contracts";
import { isModelProviderAllowed, koalaPickerAdmits } from "./model-provider-policy.js";
import {
  assertAllowedOpenAiCompatibleUrl,
  assertHttpsForKeyedOpenAiCompatibleUrl,
} from "./models/endpoints/openai-compatible-url.js";
import { parseModelSecret } from "./models/model-secret.js";
import type { CodexLiveCatalog } from "./runtime/pi/models/pi-codex-catalog.js";
import { codexAccountModels } from "./runtime/pi/models/pi-codex-catalog.js";
import type { ProviderCatalogCache } from "./runtime/pi/models/pi-live-catalog.js";
import { liveCatalogEntry, readSecretCatalog } from "./runtime/pi/models/pi-live-catalog.js";

export type CompanyCatalogSettings = {
  allowPrivateEndpoint: boolean;
  codex?: CodexLiveCatalog;
  provider: ProviderCatalogCache;
};

/** A provider may narrow a grant to models served by this account. It cannot grant another model. */
export async function companySettingsCatalog(
  settings: CompanyCatalogSettings,
  row: { id: string; provider: string; secretId: string; ciphertext: string },
  plaintext: string,
  granted: ReadonlySet<string>,
  base: readonly ModelCatalogEntry[],
) {
  const secret = parseModelSecret(plaintext);
  const method = secret.kind === "oauth" ? "oauth" : "api-key";
  const provider = canonicalPiProviderId(row.provider);
  const endpoint = secret.kind === "openai_compatible" ? secret.baseUrl : undefined;
  const candidates = [...granted].filter((id) =>
    koalaPickerAdmits(provider, id, [method], endpoint),
  );
  const liveAuth = new Set<string>();
  if (
    !candidates.length ||
    !isModelProviderAllowed(provider, method) ||
    (secret.kind === "oauth" && secret.reconnectRequired)
  )
    return { entries: [], liveAuth };
  if (secret.kind === "openai_compatible") {
    const url = assertAllowedOpenAiCompatibleUrl(secret.baseUrl, {
      allowPrivate: settings.allowPrivateEndpoint,
    });
    assertHttpsForKeyedOpenAiCompatibleUrl(
      url,
      secret.apiKey,
      Boolean(Object.keys(secret.headers ?? {}).length),
    );
    return { entries: base.filter((entry) => entry.provider === provider), liveAuth };
  }

  const stored = { id: row.secretId, ciphertext: row.ciphertext };
  const secrets = { load: async () => plaintext };
  const accountModels =
    provider === "openai-codex" && secret.kind === "oauth"
      ? await codexAccountModels(
          settings.codex,
          ORGANIZATION_MODEL_CONNECTION_PREFIX + row.id,
          secret,
        )
      : undefined;
  // An unrelated catalog must not replace the known models of this Codex connection.
  const codex = accountModels?.some((model) =>
    base.some((card) => card.provider === provider && card.id === model.slug),
  )
    ? accountModels
    : undefined;
  const offered =
    codex?.map((model) => model.slug) ??
    (secret.kind === "api_key"
      ? await readSecretCatalog(settings.provider, secrets, provider, stored)
      : provider === "xai"
        ? await settings.provider.readXaiSubscription(stored, secrets)
        : undefined);
  const catalog = new Map(
    base.filter((entry) => entry.provider === provider).map((entry) => [entry.id, entry]),
  );
  const entries: ModelCatalogEntry[] = [];
  for (const id of candidates) {
    if (offered && !offered.includes(id)) continue;
    const card =
      catalog.get(id) ?? (offered?.includes(id) ? liveCatalogEntry(provider, id) : undefined);
    if (!card) continue;
    const live = codex?.find((model) => model.slug === id);
    if (live) liveAuth.add(id);
    entries.push(
      live?.supportsImages === undefined ? card : { ...card, images: live.supportsImages },
    );
  }
  return { entries, liveAuth };
}
