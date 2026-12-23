export type ModelLocation = "external" | "enclave" | "local";

export function modelLocationField(value: unknown): { modelLocation?: ModelLocation } {
  return value === "local" || value === "enclave" || value === "external"
    ? { modelLocation: value }
    : {};
}
