import type { KoalaModelDenialReason, ModelCatalogEntry } from "@rakazo/contracts";
import {
  canonicalPiProviderId,
  isKoalaModelDenialReason,
  MODEL_PROVIDER_NOT_ALLOWED_MESSAGE,
} from "@rakazo/contracts";
import { newestModelsFirst } from "@rakazo/core";
import { bundledDecisionTargets } from "./approvals/decision-models.js";
import { modelProviderAllowed, modelProviderAllowlist } from "./models/model-provider-allowlist.js";
import { localBaseUrl, localModelIds } from "./runtime/pi/models/pi-local-provider-id.js";
import {
  bundledPiCatalog,
  isCatalogProviderBaseUrl,
} from "./runtime/pi/models/pi-models.js";

/** The catalog's existing connection kinds; stored secrets use api_key/openai_compatible. */
export type ModelProviderConnectionType = "oauth" | "api-key";

/** The original provider allowlist applies equally to both connection methods. */
export function modelProviderPolicy(): ReadonlySet<string> | undefined {
  const providers = modelProviderAllowlist();
  return providers
    ? new Set([...providers].flatMap((provider) => [provider + ":oauth", provider + ":api-key"]))
    : undefined;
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
    // Koala fork: only what Koala Gateway sends, by its own check. A connection form is no model.
    if (!entry.placeholder && !koalaGatewayAdmits(provider, entry.id)) return [];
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

/** Check the selected target without restricting the provider to Koala's former catalog. */
export function koalaTargetDenial(
  providerId: string,
  model: string,
  method: ModelProviderConnectionType,
  endpoint?: string,
) {
  const provider = canonicalPiProviderId(providerId);
  if (!modelProviderAllowed(modelProviderAllowlist(), provider))
    return "fornitore o metodo non ammesso";
  if (provider === "local") {
    if (!localModelIds().includes(model)) return "fuori catalogo";
    if (endpoint !== undefined && endpoint !== localBaseUrl()) return "destinatario fuori catalogo";
    if (method !== "api-key") return "fornitore o metodo non ammesso";
    return;
  }
  const auth = compiledModelAuth(provider, model);
  if (auth && auth !== "both" && auth !== method) return "fornitore o metodo non ammesso";
  // Compatible endpoints are checked by the original URL policy at connection and at use.
  if (
    auth &&
    endpoint &&
    provider !== "openai-compatible" &&
    !isCatalogProviderBaseUrl(provider, endpoint)
  )
    return "destinatario fuori catalogo";
}

const BOTH_METHODS: readonly ModelProviderConnectionType[] = ["oauth", "api-key"];

/**
 * Match the Gateway's provider and authentication checks when showing a model.
 */
export function koalaGatewayAdmits(
  provider: string,
  id: string,
  methods: readonly ModelProviderConnectionType[] = BOTH_METHODS,
  endpoint?: string,
): boolean {
  return methods.some((method) => !koalaTargetDenial(provider, id, method, endpoint));
}

/** The picker follows the configured provider list and original catalog. */
export function koalaPickerAdmits(
  provider: string,
  id: string,
  methods: readonly ModelProviderConnectionType[] = BOTH_METHODS,
  endpoint?: string,
): boolean {
  return koalaGatewayAdmits(provider, id, methods, endpoint);
}

export function koalaAllowedModels() {
  const entries = [
    ...bundledPiCatalog(),
    ...bundledDecisionTargets(),
    ...localModelIds().map((id) => ({ provider: "local", id })),
  ];
  return entries.filter(({ provider, id }) => koalaGatewayAdmits(provider, id));
}

/** Admitted models to choose instead: the same provider's, by the same method, newest first. */
export function koalaModelAlternatives(provider: string, method?: ModelProviderConnectionType) {
  const admitted = koalaAllowedModels();
  const id = canonicalPiProviderId(provider);
  const same = admitted.filter(
    (entry) =>
      entry.provider === id && (!method || koalaGatewayAdmits(entry.provider, entry.id, [method])),
  );
  return newestModelsFirst(same.length ? same : admitted);
}

const KOALA_DENIAL_WHY: Record<KoalaModelDenialReason, string> = {
  "fuori catalogo":
    "non è nel catalogo di Koala: Koala manda richieste solo ai modelli del suo catalogo, non a quelli che compaiono soltanto nell'elenco del fornitore",
  "ID escluso": "non è tra i modelli che chi gestisce questa installazione ha ammesso",
  "fornitore o metodo non ammesso":
    "è di un fornitore, o è collegato in un modo, che questa installazione non ammette",
  "destinatario fuori catalogo":
    "andrebbe a un indirizzo diverso da quello del fornitore nel catalogo di Koala",
};
const KOALA_DENIAL_MAX_ALTERNATIVES = 8;

/** Which model, why Koala Gateway refuses it, and which admitted models to choose instead. */
function koalaDenialExplanation(
  provider: string,
  model: string,
  reason: KoalaModelDenialReason,
  method: ModelProviderConnectionType | undefined,
  sent: boolean,
): string {
  const names = [
    ...new Set(
      koalaModelAlternatives(provider, method).map((entry) =>
        "label" in entry && entry.label ? entry.label : `${entry.provider}/${entry.id}`,
      ),
    ),
  ];
  const shown = names.slice(0, KOALA_DENIAL_MAX_ALTERNATIVES);
  const more = names.length - shown.length;
  const choose = !names.length
    ? "Su questa installazione nessun modello è ammesso: chiedi a chi la gestisce."
    : `Scegli al suo posto ${names.length === 1 ? "questo modello" : "uno di questi"}: ${shown.join(", ")}${more ? ` (e altri ${more} nel menu del modello)` : ""}.`;
  const nothingSent = sent
    ? " Koala non gli ha mandato nulla e non ha provato un altro modello al suo posto."
    : "";
  return `Il modello ${provider}/${model || "?"} ${KOALA_DENIAL_WHY[reason]}.${nothingSent} ${choose}`;
}

/**
 * What Koala Gateway says when it refuses a model: which model, why, that nothing was sent and no
 * other model was tried, and which admitted models to choose instead (fase 1: no silent fallback).
 * It starts with «Koala Gateway: <reason>.», as the decision log names it.
 */
export function koalaModelDenialMessage(
  provider: string,
  model: string,
  reason: KoalaModelDenialReason,
  method?: ModelProviderConnectionType,
): string {
  return `Koala Gateway: ${reason}. ${koalaDenialExplanation(provider, model, reason, method, true)}`;
}

/**
 * Why a model cannot be chosen, when Koala Gateway would refuse it by every given method; nothing
 * when it admits it.
 */
export function koalaModelChoiceError(
  provider: string,
  model: string,
  methods: readonly ModelProviderConnectionType[] = BOTH_METHODS,
): string | undefined {
  const reasons = methods.map((method) => koalaTargetDenial(provider, model, method));
  if (reasons.some((reason) => !reason)) return undefined;
  const reason = reasons.find((found) => found && isKoalaModelDenialReason(found)) ?? reasons[0];
  if (!reason || !isKoalaModelDenialReason(reason)) return `Koala Gateway: ${reason}.`;
  const method = methods.length === 1 ? methods[0] : undefined;
  return `Koala Gateway non ammette questo modello. ${koalaDenialExplanation(provider, model, reason, method, false)}`;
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
