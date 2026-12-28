import { t } from "@lingui/core/macro";
import { bestEffort } from "@secondfire/logging/best-effort";
import * as SecureStore from "expo-secure-store";
import { Alert } from "react-native";
import { currentApiBase } from "../api/api";
import { usesCustomApiBase } from "../api/endpoint";
import { openExternalUrl } from "../platform/open-url";

const ASKED_KEY = "rakazo.self-hosted-support-asked";
// Redirects on the website, so the payment pages can change without an app release.
// SECONDFIRE: brand
const SUPPORTER_URL = "https://secondfire.app/supporter";
const PRIORITY_SUPPORT_URL = "https://secondfire.app/priority-support";

let asked = false;

export function selfHosted(): boolean {
  // SECONDFIRE: distribution
  return (
    usesCustomApiBase(currentApiBase()) &&
    ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1" ||
      Boolean(
        process.env.EXPO_PUBLIC_SECONDFIRE_SUPPORT_URL || process.env.EXPO_PUBLIC_KOALA_SUPPORT_URL,
      ))
  );
}

export function showSelfHostedSupport(): void {
  // SECONDFIRE: distribution
  if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1") {
    const support =
      process.env.EXPO_PUBLIC_SECONDFIRE_SUPPORT_URL || process.env.EXPO_PUBLIC_KOALA_SUPPORT_URL;
    if (support) void openExternalUrl(support);
    return;
  }
  Alert.alert(
    t`Support Rakazo`,
    t`Rakazo is free to self-host. If you'd like to support it, subscribers can email support@rakazo.com for help.`,
    [
      { text: t`Support for $25 / month`, onPress: () => void openExternalUrl(SUPPORTER_URL) },
      {
        text: t`Priority support for $100 / month`,
        onPress: () => void openExternalUrl(PRIORITY_SUPPORT_URL),
      },
      { text: t`Not now`, style: "cancel" },
    ],
  );
}

/**
 * Asks a self-hosted server's user once per device; Settings keeps the way back. Resolves true
 * when it asked. A failed read leaves the offer for a later inbox visit.
 */
export async function offerSelfHostedSupportOnce(isActive: () => boolean): Promise<boolean> {
  if (asked || !selfHosted()) return false;
  asked = true;
  const stored = await bestEffort(
    "self-hosted support read",
    SecureStore.getItemAsync(ASKED_KEY).then((value) => value ?? ""),
  );
  if (stored === "1") return false;
  if (stored === undefined || !isActive()) {
    asked = false;
    return false;
  }
  showSelfHostedSupport();
  // A failed save only means asking once more after a restart.
  await bestEffort("self-hosted support save", SecureStore.setItemAsync(ASKED_KEY, "1"));
  return true;
}

/** Test-only: forget the in-process offer. */
export function resetSelfHostedSupportForTests(): void {
  asked = false;
}
