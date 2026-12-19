import { botPaletteColor, parseBotAvatarValue } from "@rakazo/contracts";
import type { ExistingBotLook, NewBotLook } from "../../bots/bot-look.js";
import { pickLeastUsed } from "../../bots/bot-look.js";
import { contrastRatio, shippedHash, shippedRandom } from "../bot-avatar-colors.js";
import { flames, palette } from "./art.js";

export { flames };
export const cloudWhite = palette.cloudWhite;

const fills = new Map<string, string>(flames.map(({ hex, fill }) => [hex, fill]));

/** Keep the saved swatch independent of its ink on screen. */
export function flameFill(color: string) {
  return fills.get(color) ?? color;
}

// Keep the previous eight mappings and the twelve explicit indices stable across upgrades.
const legacyShapes = [10, 4, 1, 2, 11, 3, 0, 6];

// Original palette names cover both generations of hex values. The remaining aliases
// are the early yellow and the December 16 flame colors, which can occur on any shape.
const colors = new Map<string, string>();
for (const [hue, ...aliases] of [
  [palette.cloudWhite, "white"],
  [palette.violet, "violet", "#886C93", "#797291"],
  [palette.emerald, "green", "#557E6E"],
  [palette.tangerine, "orange", "brown"],
  [palette.turquoise, "cyan", "#437E89", "#2C8374"],
  [palette.skyBlue, "blue", "#58799A"],
  [palette.sunYellow, "yellow", "#FFDB38", "#897440"],
  [palette.coralRed, "red", "#9E6864"],
  [palette.orchid, "magenta"],
  [palette.graphite, "gray", "#6C7782"],
  [palette.hotPink, "#AC5F70", "#9B6680"],
  [palette.lime, "#697C52"],
] as const) {
  colors.set(hue, hue);
  for (const alias of aliases) {
    const original = botPaletteColor(alias);
    colors.set(original?.hex ?? alias, hue);
    if (original?.previousHex) colors.set(original.previousHex, hue);
  }
}

export function flameValue(shape: number, color: string) {
  return `${color}::shape_${legacyShapes.length + shape}`;
}

export function flameLook(value: string, identity = "") {
  const parsed = parseBotAvatarValue(value);
  // The upstream parser folds the index modulo eight, so read the original suffix.
  const index = parsed.kind === "shape" ? Number(value.split("::shape_")[1]) : -1;
  const shape =
    Number.isSafeInteger(index) && index >= 0
      ? (legacyShapes[index] ?? (index - legacyShapes.length) % flames.length)
      : shippedHash(identity || value) % flames.length;
  const stored =
    "color" in parsed && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(parsed.color)
      ? parsed.color
      : undefined;
  const color = stored ? (colors.get(stored.toUpperCase()) ?? stored) : flames[shape]!.hex;
  return { shape, color };
}

/** A reserved id breaks ties predictably. Use every profile before repeating it in a space. */
export function newFlameInput(look: NewBotLook, existing: readonly ExistingBotLook[]) {
  const { id, color } = look;
  if (parseBotAvatarValue(color).kind === "shape") return { id, color };
  const used = existing.map((bot) => flameLook(bot.color ?? "", bot.id));
  const random = shippedRandom(shippedHash(id));
  const shape = pickLeastUsed(
    flames.map((_, i) => i),
    used.map((bot) => bot.shape),
    random,
  );
  const preferred = flames[shape]!.hex;
  const repeated = used.filter((bot) => bot.shape === shape).map((bot) => bot.color);
  const tint = !used.some((bot) => bot.color === preferred)
    ? preferred
    : pickLeastUsed(
        flames.map((item) => item.hex),
        used.map((bot) => bot.color),
        random,
        repeated,
      );
  return { id, color: flameValue(shape, tint) };
}

export function flameArt(value: string, identity: string | undefined, size: number) {
  const { shape, color: swatch } = flameLook(value, identity);
  const color = flameFill(swatch);
  const drawing = flames[shape]!;
  const art = size < 32 ? drawing.compact : drawing.full;
  // Only the white slot (now ice blue) and low-contrast custom colors need a neutral keyline.
  // Leave the other silhouettes flat in both themes.
  const lightContrast = contrastRatio(color, "#FFFFFF");
  const darkContrast = contrastRatio(color, "#18191C");
  const outline = Math.min(darkContrast, lightContrast) < 3;
  return {
    ...art,
    shape,
    color,
    edge: outline ? "#777980" : undefined,
    eyeColor: darkContrast >= lightContrast ? "#18191C" : "#FFFFFF",
  };
}

export function flameNotification(bot: { id: string; color: string }) {
  const { body, eyes, color, edge, eyeColor, units } = flameArt(bot.color, bot.id, 96);
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 ${units} ${units}"><path fill="${color}" stroke="${edge ?? "none"}" stroke-width="0.66" stroke-linejoin="round" d="${body}"/><path fill="${eyeColor}" d="${eyes}"/></svg>`,
    )
  );
}
