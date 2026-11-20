import type { ModelCatalogEntry } from "@rakazo/contracts";
import { canonicalPiProviderId, MODEL_PROVIDER_NOT_ALLOWED_MESSAGE } from "@rakazo/contracts";
import { bundledDecisionTargets } from "./approvals/decision-models.js";
import {
  assertModelProviderAllowed as assertDeploymentProviderAllowed,
  modelProviderAllowed,
  modelProviderAllowlist,
} from "./models/model-provider-allowlist.js";
import {
  koalaLoopback,
  localBaseUrl,
  localModelIds,
} from "./runtime/pi/models/pi-local-provider-id.js";
import {
  bundledPiCatalog,
  isCatalogProviderBaseUrl,
  unfilteredPiCatalog,
} from "./runtime/pi/models/pi-models.js";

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
  const catalog = [...unfilteredPiCatalog(), ...bundledDecisionTargets()];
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
            ? "signIn" in model &&
              Boolean(model.signIn) &&
              (model.auth === "oauth" || model.auth === "both")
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
  type?: ModelProviderConnectionType,
): void {
  // New upstream callers check the deployment list without choosing a connection kind.
  if (type === undefined) {
    assertDeploymentProviderAllowed(provider);
    return;
  }
  if (
    !modelProviderAllowed(modelProviderAllowlist(), provider) ||
    !isModelProviderAllowed(provider, type)
  ) {
    throw new ModelProviderNotAllowedError();
  }
}

/** Filter the final shared catalog, including live entries and decision models. */
export function allowedModelProviderCatalog<T extends ModelCatalogEntry>(
  entries: readonly T[],
  deploymentProvider?: string,
): T[] {
  const allowed = modelProviderPolicy();
  const deploymentAllowed = modelProviderAllowlist();
  const offered = entries.filter((entry) =>
    modelProviderAllowed(deploymentAllowed, entry.provider),
  );
  if (!allowed) return offered;
  return offered.flatMap((entry): T[] => {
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

const modelAuthIndex = new WeakMap<
  ReturnType<typeof bundledPiCatalog>,
  Map<string, ModelCatalogEntry["auth"]>
>();
function compiledModelAuth(provider: string, id: string) {
  const catalog = bundledPiCatalog();
  let index = modelAuthIndex.get(catalog);
  if (!index) {
    index = new Map();
    for (const entry of [...bundledDecisionTargets(), ...catalog]) {
      index.set(`${entry.provider}/${entry.id}`, entry.auth);
    }
    modelAuthIndex.set(catalog, index);
  }
  return index.get(`${provider}/${id}`);
}

/** These checks apply to the final provider and its actual authentication method. */
export function koalaTargetDenial(
  providerId: string,
  model: string,
  method: ModelProviderConnectionType,
  endpoint?: string,
) {
  const provider = canonicalPiProviderId(providerId);
  const ids = (process.env.KOALA_MODEL_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (ids.length && !ids.includes(model)) return "ID escluso";
  const allowed = modelProviderPolicy();
  if (provider === "local" && localModelIds().includes(model)) {
    const configured = localBaseUrl();
    if (endpoint !== undefined && endpoint !== configured)
      return "destinatario locale non configurato";
    if (method !== "api-key") return "fornitore o metodo non ammesso";
    if (koalaLoopback(configured) || allowed?.has("local:api-key")) return;
    return "destinatario locale non ammesso";
  }
  const auth = compiledModelAuth(provider, model);
  if (!auth) return "fuori catalogo";
  if ((auth !== "both" && auth !== method) || !allowed?.has(`${provider}:${method}`))
    return "fornitore o metodo non ammesso";
  if (endpoint && !isCatalogProviderBaseUrl(provider, endpoint))
    return "destinatario fuori catalogo";
}

export function koalaAllowedModels() {
  const entries = [
    ...bundledPiCatalog(),
    ...bundledDecisionTargets(),
    ...localModelIds().map((id) => ({ provider: "local", id })),
  ];
  return entries.filter(
    ({ provider, id }) =>
      !koalaTargetDenial(provider, id, "oauth") || !koalaTargetDenial(provider, id, "api-key"),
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
