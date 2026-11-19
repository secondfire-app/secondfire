import type { ModelCatalogEntry } from "@rakazo/contracts";
import { canonicalPiProviderId, MODEL_PROVIDER_NOT_ALLOWED_MESSAGE } from "@rakazo/contracts";
import { bundledPiCatalog, listPiCatalog } from "./runtime/pi/models/pi-models.js";

/** The catalog's existing connection kinds; stored secrets use api_key/openai_compatible. */
export type ModelProviderConnectionType = "oauth" | "api-key";

let cachedPolicy:
  | { value: string | undefined; allowed: ReadonlySet<string> | undefined }
  | undefined;

/** Reuse startup validation until configuration changes; failed parses never enter the cache. */
export function modelProviderPolicy(
  value = process.env.KOALA_MODEL_PROVIDERS,
): ReadonlySet<string> | undefined {
  if (cachedPolicy && cachedPolicy.value === value) return cachedPolicy.allowed;
  const allowed = parseModelProviderPolicy(value);
  cachedPolicy = { value, allowed };
  return allowed;
}

/** Empty means unrestricted. Validate against connection methods actually offered by the app. */
function parseModelProviderPolicy(value: string | undefined): ReadonlySet<string> | undefined {
  if (!value?.trim()) return undefined;
  const catalog = listPiCatalog();
  const allowed = new Set<string>();
  for (const raw of value.split(",")) {
    const entry = raw.trim();
    const parts = entry.split(":");
    const [provider, type] = parts;
    const known =
      parts.length === 2 &&
      catalog.some(
        (model) =>
          model.provider === provider &&
          (type === "oauth"
            ? Boolean(model.signIn) && (model.auth === "oauth" || model.auth === "both")
            : type === "api-key" && (model.auth === "api-key" || model.auth === "both")),
      );
    if (!known)
      throw new Error(
        `Invalid KOALA_MODEL_PROVIDERS entry "${entry}": expected a supported provider:oauth or provider:api-key.`,
      );
    allowed.add(entry);
  }
  return allowed;
}

export class ModelProviderNotAllowedError extends Error {
  constructor() {
    super(MODEL_PROVIDER_NOT_ALLOWED_MESSAGE);
    this.name = "ModelProviderNotAllowedError";
  }
}

/** Whether this personal connection type is enabled; omission asks whether any type is allowed. */
export function isModelProviderAllowed(
  provider: string,
  type?: ModelProviderConnectionType,
): boolean {
  const allowed = modelProviderPolicy();
  const id = canonicalPiProviderId(provider);
  return (
    !allowed ||
    (type
      ? allowed.has(`${id}:${type}`)
      : allowed.has(`${id}:oauth`) || allowed.has(`${id}:api-key`))
  );
}

/** Personal connections only: deployment keys never pass through this policy. */
export function assertModelProviderAllowed(
  provider: string,
  type: ModelProviderConnectionType,
): void {
  if (!isModelProviderAllowed(provider, type)) {
    throw new ModelProviderNotAllowedError();
  }
}

/** Filter the final shared catalog, including live entries and decision models. */
export function allowedModelProviderCatalog<T extends ModelCatalogEntry>(
  entries: readonly T[],
  deploymentProvider?: string,
): T[] {
  const allowed = modelProviderPolicy();
  if (!allowed) return [...entries];
  return entries.flatMap((entry): T[] => {
    const provider = canonicalPiProviderId(entry.provider);
    const oauth =
      allowed.has(`${provider}:oauth`) && (entry.auth === "oauth" || entry.auth === "both");
    const apiKey = allowed.has(`${provider}:api-key`) && entry.auth !== "oauth";
    if (!oauth && !apiKey) {
      return entry.managed || provider === deploymentProvider
        ? [{ ...entry, personalConnectionAllowed: false }]
        : [];
    }
    return [
      {
        ...entry,
        auth: oauth && apiKey ? "both" : oauth ? "oauth" : "api-key",
        ...(!oauth
          ? { signIn: undefined, subscription: false, oauthLabel: undefined, authHint: undefined }
          : {}),
      },
    ];
  });
}

/** Exact model IDs approved by the operator, further restricted to bundled provider/method pairs. */
export function koalaAllowedModels() {
  const providers = modelProviderPolicy();
  const ids = new Set(
    (process.env.KOALA_MODEL_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
  return bundledPiCatalog().filter(
    (model) =>
      (!ids.size || ids.has(model.id)) &&
      ((model.auth !== "api-key" && providers?.has(`${model.provider}:oauth`)) ||
        (model.auth !== "oauth" && providers?.has(`${model.provider}:api-key`))),
  );
}

export function koalaModelFailureMessage(
  provider: string | null | undefined,
  id: string | null | undefined,
  reason: string,
) {
  const alternatives = koalaAllowedModels().map((entry) => `${entry.provider}/${entry.id}`);
  const model = provider && id ? `${provider}/${id}` : "nessun modello selezionato";
  return `Modello indisponibile (${model}). ${reason}\nModelli ammessi: ${alternatives.join(", ") || "nessuno"}. Scegli il modello nelle impostazioni.`;
}
