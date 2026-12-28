import { symbolColors } from "@secondfire/secondfire-brand/symbol";
import type { ResolvedAppearance } from "@secondfire/ui-tokens";
import { tokensForAppearance as defaults } from "@secondfire/ui-tokens";

const surfaces = {
  light: { ...defaults("light"), background: symbolColors.ink, foreground: symbolColors.graphite },
  dark: { ...defaults("dark"), background: symbolColors.graphite, foreground: symbolColors.ink },
};

export function tokensForAppearance(appearance: ResolvedAppearance) {
  return (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1"
    ? surfaces[appearance]
    : defaults(appearance);
}
