import type { ParsedBotAvatar } from "@secondfire/contracts";
import { parseBotAvatarValue } from "@secondfire/contracts";
import { resolvePersonaColorDef, shippedBotAvatarShapePath } from "@secondfire/core";

export type MobileBotAvatarPresentation =
  | Exclude<ParsedBotAvatar, { kind: "shape" }>
  | { kind: "shape"; color: string; shapeIndex: number; shapePath: string };

/** Resolve a stored `bots.color` value for native rendering, including shape paths. */
export function mobileBotAvatarPresentation(color: string): MobileBotAvatarPresentation {
  const parsed = parseBotAvatarValue(color);
  if (parsed.kind === "color") {
    // A color saved as its earlier, deeper value draws as the color's current one.
    return {
      ...parsed,
      color: resolvePersonaColorDef("preview", parsed.color).hex,
    };
  }
  if (parsed.kind !== "shape") return parsed;
  const colorDef = resolvePersonaColorDef("preview", parsed.color);
  return {
    ...parsed,
    color: colorDef.hex,
    shapePath: shippedBotAvatarShapePath(parsed.shapeIndex),
  };
}
