import { ClientError } from "@secondfire/core";

export class PilotPermissionError extends ClientError {
  constructor(kind: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT", message: string) {
    super(kind, message, "KOALA_PERMISSION_REFUSED", { details: { scope: "koala-permissions" } });
  }
}

export function found<T>(value: T | undefined): T {
  if (value === undefined) throw new PilotPermissionError("NOT_FOUND", "Elemento non trovato.");
  return value;
}
