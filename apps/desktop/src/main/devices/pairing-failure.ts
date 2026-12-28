import { ClientError } from "@secondfire/core";
import { getLogger } from "@secondfire/logging";
import { t } from "../i18n.js";

export type PairingReason = "storage" | "session" | "network" | "refused" | "local";

export class PairingFailure extends ClientError {
  constructor(readonly reason: PairingReason) {
    super(
      reason === "session"
        ? "UNAUTHORIZED"
        : reason === "refused"
          ? "FORBIDDEN"
          : "SERVICE_UNAVAILABLE",
      reason,
    );
  }
}

export async function storageAvailable(check: () => Promise<boolean>) {
  try {
    return await check();
  } catch {
    return false;
  }
}

export function storageFailure(): never {
  throw new PairingFailure("storage");
}

export function pairingMessage(error: unknown) {
  const reason = error instanceof PairingFailure ? error.reason : "local";
  getLogger().warn("desktop.device.pair.failed", { reason });
  switch (reason) {
    case "storage":
      return process.platform === "darwin"
        ? t(
            "Cannot access Keychain. Unlock your login keychain, try again and allow access when asked.",
          )
        : t("Secure storage is unavailable. Unlock it and try again.");
    case "session":
      return t("Your session expired. Sign in again and retry.");
    case "network":
      return t("Cannot reach the server. Check your connection and try again.");
    case "refused":
      return t("The server refused the connection. Ask your administrator to check access.");
    case "local":
      return t(
        "Cannot update access on this computer. Check disk space and permissions and try again.",
      );
  }
}
