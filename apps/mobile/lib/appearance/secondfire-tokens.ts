import { lookTokens, phoneLookFor } from "@secondfire/secondfire-brand/look";
import { symbolColors } from "@secondfire/secondfire-brand/symbol";
import type { ResolvedAppearance } from "@secondfire/ui-tokens";
import { tokensForAppearance as defaults } from "@secondfire/ui-tokens";

const surfaces = {
  light: { ...defaults("light"), background: symbolColors.ink, foreground: symbolColors.graphite },
  dark: { ...defaults("dark"), background: symbolColors.graphite, foreground: symbolColors.ink },
};

const phone = {
  light: { ...defaults("light"), ...lookTokens("light", phoneLookFor("light")) },
  dark: { ...defaults("dark"), ...lookTokens("dark", phoneLookFor("dark")) },
};

export function tokensForAppearance(appearance: ResolvedAppearance, newLook = false) {
  if (newLook) return phone[appearance];
  return (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1"
    ? surfaces[appearance]
    : defaults(appearance);
}
