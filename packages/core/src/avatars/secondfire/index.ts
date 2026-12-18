import { BOT_COLOR_LIST, parseBotAvatarValue } from "@rakazo/contracts";
import type { ExistingBotLook, NewBotLook } from "../../bots/bot-look.js";
import { pickLeastUsed } from "../../bots/bot-look.js";
import { contrastRatio, shippedHash, shippedRandom } from "../bot-avatar-colors.js";
import { cloudWhite, flames } from "./art.js";

export { cloudWhite, flames };

// Keep the previous eight mappings and the twelve explicit indices stable across upgrades.
const legacyShapes = [10, 4, 1, 2, 11, 3, 0, 6];
const legacyColors: Record<string, number> = {
  white: 10,
  violet: 2,
  green: 1,
  orange: 3,
  cyan: 11,
  blue: 5,
  yellow: 6,
  brown: 7,
  red: 0,
  magenta: 9,
  gray: 4,
};
const colors = new Map<string, string>([["#FFDB38", flames[6].hex]]);
for (const { id, hex, previousHex } of BOT_COLOR_LIST) {
  const match = flames[legacyColors[id] ?? -1];
  if (!match) continue;
  colors.set(hex, match.hex);
  if (previousHex) colors.set(previousHex, match.hex);
}
for (const { hex, previousHex } of flames) {
  colors.set(previousHex, hex);
  colors.set(hex, hex);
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
  const { shape, color } = flameLook(value, identity);
  const drawing = flames[shape]!;
  const art = size < 32 ? drawing.compact : drawing.full;
  // Only white and custom colors need a neutral keyline. Leave saturated silhouettes flat.
  const lightContrast = contrastRatio(color, "#FFFFFF");
  const darkContrast = contrastRatio(color, "#18191C");
  const outline =
    color === cloudWhite || (!colors.has(color) && Math.min(darkContrast, lightContrast) < 3);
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
