import { canonicalPiProviderId } from "@secondfire/contracts";
import { readSecondfireEnv } from "@secondfire/core";
import * as z from "zod";

export function loopbackEndpoint(raw: string, pathname?: string) {
  const url = new URL(raw);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    (pathname !== undefined && url.pathname !== pathname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Koala requires a loopback HTTP endpoint with an explicit port");
  return url.href;
}

const connection = z.object({
  label: z.string().trim().min(1).max(100),
  provider: z
    .string()
    .min(1)
    .transform((id) => canonicalPiProviderId(id.trim().toLowerCase())),
  method: z.enum(["subscription", "consumption"]),
  upstream: z.string().refine((value) => {
    try {
      return loopbackEndpoint(value, "/v1") === value;
    } catch {
      return false;
    }
  }),
  upstreamModel: z.string().min(1),
  token: z.string().min(1).optional(),
  backup: z.string().min(1).optional(),
  location: z.enum(["external", "enclave", "local"]).default("external"),
});

export const configuredLocalModels = () =>
  (process.env.RAKAZO_LOCAL_MODELS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

export const configuredReasoningModels = () =>
  (process.env.RAKAZO_LOCAL_REASONING_MODELS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

export function gatewayModels() {
  const raw = readSecondfireEnv("GATEWAY_MODELS");
  return raw ? z.record(z.string().min(1), connection).parse(JSON.parse(raw)) : undefined;
}

export function gatewayModel(id: string) {
  const models = gatewayModels();
  return models && Object.hasOwn(models, id) ? models[id] : undefined;
}

export function gatewayProviders() {
  const allowed = new Set(
    (process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST ?? "")
      .split(",")
      .map((id) => canonicalPiProviderId(id.trim().toLowerCase()))
      .filter(Boolean),
  );
  return allowed.size ? allowed : null;
}

export function pilotModelConfigured(id: string) {
  const model = gatewayModel(id);
  const providers = gatewayProviders();
  return (
    configuredLocalModels().includes(id) &&
    (!readSecondfireEnv("GATEWAY_MODELS") ||
      (model !== undefined && (!providers || providers.has(model.provider))))
  );
}

export function companyModelLabel(id: string) {
  return gatewayModel(id)?.label ?? id;
}

export function gatewayRouteLocation(modelId: string): "local" | "enclave" | "external" {
  const routes = gatewayModels();
  if (!routes) return "external";
  const location = routes[modelId]?.location ?? "external";
  const available = new Set(configuredLocalModels());
  const seen = new Set<string>();
  for (let id: string | undefined = modelId; id; id = routes[id]?.backup) {
    if (
      seen.has(id) ||
      !available.has(id) ||
      !Object.hasOwn(routes, id) ||
      routes[id]?.location !== location
    )
      return "external";
    seen.add(id);
  }
  return location;
}
