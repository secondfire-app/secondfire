import type { LabFeature } from "@secondfire/contracts";

/**
 * In the new look «Needs you» opens the card page, so that page comes with the look even for an
 * account that left its Lab off. An install that turned the page off keeps it off.
 */
export function withCardPage(
  labs: readonly LabFeature[],
  available: readonly LabFeature[],
): readonly LabFeature[] {
  return labs.includes("dashboard") || !available.includes("dashboard")
    ? labs
    : [...labs, "dashboard"];
}
