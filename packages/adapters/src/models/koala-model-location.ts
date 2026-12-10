import { parseModelSecret, serializeModelSecret } from "./model-secret.js";

export type ModelLocation = "external" | "enclave" | "local";

export function modelLocationField(value: unknown): { modelLocation?: ModelLocation } {
  return value === "local" || value === "enclave" || value === "external"
    ? { modelLocation: value }
    : {};
}

export function withOrganizationModelLocation(plaintext: string, modelLocation?: ModelLocation) {
  if (modelLocation === undefined) return plaintext;
  const secret = parseModelSecret(plaintext);
  return secret.kind === "api_key" || secret.kind === "openai_compatible"
    ? serializeModelSecret({ ...secret, modelLocation })
    : plaintext;
}
