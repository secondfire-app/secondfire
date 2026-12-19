import * as Updates from "expo-updates";
import { Platform } from "react-native";
import { downloadUpdate, reloadBundle } from "./client-update";

export type ManualUpdateResult =
  | { status: "up-to-date" }
  | { status: "ready" }
  | { status: "error"; reason: "signature" | "network" };

const SIGNATURE_ERROR =
  /\b(?:code[\s-]?sign(?:ing)?|signature|certificate|verification|invalid\s+key|rsa-v1_5)\b/i;

/** Whether the manual update control should appear in Settings (pilot iPhone builds with updates enabled). */
export function showManualUpdateControl(): boolean {
  return (
    (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1" &&
    Platform.OS === "ios" &&
    Updates.isEnabled
  );
}

export function isSignatureFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return SIGNATURE_ERROR.test(message);
}

/** Check for and stage a signed OTA update from Settings without restarting under the user. */
export async function checkForManualUpdate(): Promise<ManualUpdateResult> {
  if (!Updates.isEnabled) return { status: "up-to-date" };
  try {
    const outcome = await downloadUpdate();
    if (outcome === "update" || outcome === "rollback") {
      return { status: "ready" };
    }
    return { status: "up-to-date" };
  } catch (error) {
    return {
      status: "error",
      reason: isSignatureFailure(error) ? "signature" : "network",
    };
  }
}

/** Reload the JS runtime into the staged update. Returns false if reload fails, leaving the current version intact. */
export async function restartForManualUpdate(): Promise<boolean> {
  return reloadBundle();
}
