import { botEyeColor } from "@rakazo/ui-tokens";

export { botEyeColor };

import { BOT_COLOR_LIST, parseBotAvatarValue } from "@rakazo/contracts";
import { resolvePersonaColorDef, shippedHash } from "../bot-avatar-colors.js";
import type { LogoAvatarActivity } from "../logo-avatar-activity.js";
import { shapes } from "./art.js";

export const morbideNames = shapes.map((shape) => shape.name);
// Keep the automatic palette stable. Lemon is a manual choice only.
export const morbideColors = [
  ...BOT_COLOR_LIST,
  { id: "lemon", name: "Lemon", hex: "#FFDB38" },
].map((c) => ({ ...c, label: { id: `pixel.avatar.${c.id}`, message: c.name } }));
const legacyShapes = [10, 4, 1, 2, 11, 3, 0, 6];

export function morbideValue(shape: number, color: string) {
  // Reserve 0–7 for shipped shapes. Older clients still understand the suffix.
  return `${color}::shape_${legacyShapes.length + shape}`;
}

export function morbideLook(value: string, identity = "") {
  const parsed = parseBotAvatarValue(value);
  const def = resolvePersonaColorDef(identity, "color" in parsed ? parsed.color : undefined);
  const hex = def.hex.toUpperCase();
  const color = morbideColors.some((c) => c.hex === hex)
    ? hex
    : resolvePersonaColorDef(identity).hex;
  const index = parsed.kind === "shape" ? Number(value.split("::shape_")[1]) : -1;
  const shape =
    Number.isSafeInteger(index) && index >= 0
      ? (legacyShapes[index] ?? (index - legacyShapes.length) % shapes.length)
      : shippedHash(identity || value) % shapes.length;
  return {
    shape,
    color,
    edge: color === "#FFFFFF" || color === "#FFDB38" || def.id === "yellow" ? "#78787F" : undefined,
  };
}

export function morbideStill(shape: number, size: number) {
  const units = size <= 19 ? 16 : size <= 27 ? 24 : size <= 39 ? 32 : size <= 55 ? 48 : 64;
  const art = (shapes[shape] ?? shapes[0]!).sizes[units];
  return { units, body: art.path, eyes: art.eyes.join("") };
}

export function morbideNotification(bot: { id: string; color: string }) {
  const { shape, color, edge } = morbideLook(bot.color, bot.id);
  const { body, eyes } = morbideStill(shape, 64);
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 64 64"><path fill="${color}" stroke="${edge ?? "none"}" d="${body}"/><path fill="${botEyeColor}" d="${eyes}"/></svg>`,
    )
  );
}

export function morbideState(activity: LogoAvatarActivity, previous: LogoAvatarActivity) {
  switch (activity) {
    case "idle":
      return previous === "working" ||
        previous === "writing" ||
        previous === "computer" ||
        previous === "thinking"
        ? 5
        : 1;
    case "reading":
      return 2;
    case "thinking":
      return 3;
    case "working":
    case "computer":
    case "writing":
      return 4;
    case "waiting":
    case "error":
      return 6;
  }
}

export const loadMorbideMotion = () => import("./player.js");
