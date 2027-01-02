import { lookType, phoneLookFor } from "@secondfire/secondfire-brand/look";
import { MAX_FONT_SCALE } from "@secondfire/ui-tokens";
import type { TextStyle } from "react-native";
import { useResolvedAppearance } from "../../../../lib/native/native";

export function useInk() {
  return phoneLookFor(useResolvedAppearance());
}

export function dayTextScale(scale: number) {
  return Math.min(MAX_FONT_SCALE, Math.max(1, scale));
}

/** System text keeps Dynamic Type. Native semibold and medium are the closest SF weights. */
export function type(name: keyof typeof lookType, color: string): TextStyle {
  const { size, line, tracking, weight } = lookType[name].phone;
  return {
    color,
    fontSize: size,
    lineHeight: line,
    letterSpacing: (tracking * size) / 1000,
    fontWeight: weight >= 550 ? "600" : weight >= 500 ? "500" : "400",
  };
}
