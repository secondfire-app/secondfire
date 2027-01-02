import { botAvatarPhoto, botPaletteColor, parseBotAvatarValue } from "@secondfire/contracts";
import type { ExistingBotLook, NewBotLook } from "../../bots/bot-look.js";
import { pickLeastUsed } from "../../bots/bot-look.js";
import { contrastRatio, expandHex, shippedHash, shippedRandom } from "../bot-avatar-colors.js";
import type { LogoAvatarActivity } from "../logo-avatar-activity.js";
import { flames, palette } from "./art.js";
import { fold, jobTerms, objects, suggestedShape } from "./objects.js";

export { suggestedTrade } from "./objects.js";
export { flames };

export const flameShapes = [...flames, ...objects];
export const flameGroups = [
  {
    label: { id: "secondfire.object.jobs", message: "Jobs" },
    start: flames.length,
    items: objects,
  },
  {
    label: { id: "secondfire.object.simple-shapes", message: "Simple shapes" },
    start: 0,
    items: flames,
  },
];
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
  const slot = index - legacyShapes.length;
  const shape =
    Number.isSafeInteger(index) && index >= 0
      ? (legacyShapes[index] ?? (slot < flameShapes.length ? slot : slot % flames.length))
      : shippedHash(identity || value) % flames.length;
  const stored =
    "color" in parsed && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(parsed.color)
      ? parsed.color
      : undefined;
  const color = stored ? (colors.get(stored.toUpperCase()) ?? stored) : flameShapes[shape]!.hex;
  return { shape, color };
}

export function suggestedFlame(name: string, description = "") {
  const shape = suggestedShape(name, description);
  return shape === undefined ? undefined : flameValue(shape, flameShapes[shape]!.hex);
}

/** A reserved id breaks ties predictably. Use every profile before repeating it in a space. */
export function newFlameInput(
  look: NewBotLook,
  existing: readonly ExistingBotLook[],
  name = "",
  description = "",
) {
  const { id, color } = look;
  if (parseBotAvatarValue(color).kind === "shape") return { id, color };
  const suggested = suggestedFlame(name, description);
  if (suggested) return { id, color: suggested };
  const used = existing.map((bot) => flameLook(bot.color ?? "", bot.id));
  const random = shippedRandom(shippedHash(id));
  const shape = pickLeastUsed(
    flames.map((_, i) => i),
    used.map((bot) => bot.shape),
    random,
  );
  const preferred = flameShapes[shape]!.hex;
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

function detailFill(color: string) {
  if (color === "#F3F6FF") return "#B4C3E6";
  const hex = expandHex(color);
  return (
    "#" +
    [30, 16, 70]
      .map((ink, i) =>
        Math.round(Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16) * 0.7 + ink * 0.3)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export function flameArt(value: string, identity: string | undefined, size: number) {
  const { shape, color: swatch } = flameLook(value, identity);
  const color = flameFill(swatch);
  const drawing = flameShapes[shape]!;
  const art = size < 32 ? drawing.compact : drawing.full;
  // Only the white slot (now ice blue) and low-contrast custom colors need a neutral keyline.
  // Leave the other silhouettes flat in both themes.
  const lightContrast = contrastRatio(color, "#FFFFFF");
  const darkContrast = contrastRatio(color, "#17171C");
  const outline =
    swatch === cloudWhite || (!fills.has(swatch) && Math.min(darkContrast, lightContrast) < 3);
  return {
    ...art,
    shape,
    color,
    detail: detailFill(color),
    edge: outline ? "#777980" : undefined,
    eyeColor: darkContrast >= 4.5 ? "#17171C" : lightContrast >= 4.5 ? "#FFFFFF" : "#000000",
  };
}

export function flameNotification(bot: { id: string; color: string }) {
  const { body, eyes, color, edge, eyeColor, units, back, front, detail } = flameArt(
    bot.color,
    bot.id,
    96,
  );
  const layer = (path: string) => (path ? `<path fill="${detail}" d="${path}"/>` : "");
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 ${units} ${units}">${layer(back)}<path fill="${color}" stroke="${edge ?? "none"}" stroke-width="0.66" stroke-linejoin="round" d="${body}"/>${layer(front)}<path fill="${eyeColor}" d="${eyes}"/></svg>`,
    )
  );
}

/** Additional job names, drawing and optional swatch in the shared catalog. */
const profiles: readonly [terms: string, drawing: number, swatch?: number][] = [
  ["magazzino, magazzini, scorte, warehouse, warehouses, stockroom", 3],
  ["bandi, gare, tender, tenders, bids", 4],
  ["rilievi, misure, measurements, surveyor", 2],
  ["listino, listini, prezzi, pricing, price list", 6],
  ["garanzie, garanzia, warranties, warranty", 1],
  ["trasporti, corrieri, consegne, shipping, logistics, deliveries", 11],
  ["sicurezza, safety, security", 9],
  ["recensioni, reviews, customer reviews, feedback", 10],
  ["traduzioni, traduttore, traduce, translation, translations, translator", 8],
  ["sito, fotografie, website, photos, photography", 0],
  ["detrazioni, deductions", 7],
  ["novità, notizie, news", 5],
  ["formazione, corsi, training", 2, 1],
  ["turni, shifts", 1, 3],
  ["qualità, quality", 4, 2],
  ["fiere, eventi, exhibitions, events", 3, 10],
  ["spese, expenses", 0, 6],
  ["customer service, customer support, client support", 23],
  ["clienti esteri, estero, international clients, foreign customers", 9, 11],
];

const roles = new Map(
  jobTerms.map(([term, shape]) => [term, flameValue(shape, flameShapes[shape]!.hex)]),
);
for (const [terms, shape, swatch = shape] of profiles) {
  const value = flameValue(shape, flameShapes[swatch]!.hex);
  for (const word of fold(terms).split(", ")) roles.set(word, value);
}

function roleIn(text: string) {
  const words = fold(text).split(/[^\p{L}]+/u);
  for (const [i, word] of words.entries()) {
    const next = words[i + 1];
    const value = (next && roles.get(`${word} ${next}`)) || roles.get(word);
    if (value) return value;
  }
}

export type PortraitBot = {
  id: string;
  color: string;
  name?: string;
  title?: string;
  description?: string;
};

/** A display choice only. A picture or an explicit Secondfire drawing belongs to the person. */
export function portraitValue({ id, name, title, description, color }: PortraitBot): string {
  if (botAvatarPhoto(color)) return color;
  if (parseBotAvatarValue(color).kind === "shape") {
    const saved = flameLook(color, id);
    if (color === flameValue(saved.shape, saved.color)) return color;
  }
  for (const field of [title, name, description]) {
    const match = field && roleIn(field);
    if (match) return match;
  }
  const { shape } = flameLook("", id);
  return flameValue(shape, flames[shape]!.hex);
}

/** Keep the manual picker and the existing least-used choice for unrelated jobs. */
export function newPortraitInput(
  look: NewBotLook,
  existing: readonly ExistingBotLook[],
  name: string,
) {
  if (botAvatarPhoto(look.color)) return { id: look.id, color: look.color };
  const match = roleIn(name);
  if (!match || parseBotAvatarValue(look.color).kind === "shape")
    return newFlameInput(look, existing, name);
  return { id: look.id, color: match };
}

export type Gaze = "watching" | "working" | "finished" | "paused";

export function portraitGaze(activity: LogoAvatarActivity, status?: string, paused = false): Gaze {
  if (paused || status === "paused" || activity === "error") return "paused";
  if (status === "completed") return "finished";
  if (activity === "waiting" || activity === "idle") return "watching";
  return "working";
}

/** The badge and the puzzle have their own eye positions. */
export function eyeArcs(shape: number, gaze: "finished" | "paused") {
  const rise = gaze === "finished" ? 1 : -0.6;
  return flameShapes[shape]!.eyeCenters.map(([x, y]) => {
    const end = (y + rise).toFixed(2);
    return `M${(x - 2).toFixed(2)} ${end}Q${x.toFixed(2)} ${(y - rise * 2.4).toFixed(2)} ${(x + 2).toFixed(2)} ${end}`;
  });
}

export type PortraitEntry = { source: string; value: string; paused?: boolean; status: string };
export type PortraitRoster = ReadonlyMap<string, PortraitEntry>;
type PortraitSpace = {
  id: string;
  paused?: boolean;
  bots: readonly (PortraitBot & { status: string })[];
};

/** Prefer the current roster over a summary of the same Space. Neither client fetches faces. */
export function portraitRoster({
  spaces,
  current,
}: {
  spaces: readonly PortraitSpace[];
  current: PortraitSpace;
}): PortraitRoster {
  const result = new Map<string, PortraitEntry>();
  for (const space of [...spaces.filter(({ id }) => id !== current.id), current]) {
    for (const bot of space.bots) {
      result.set(bot.id, {
        source: bot.color,
        value: portraitValue(bot),
        paused: space.paused,
        status: bot.status,
      });
    }
  }
  return result;
}

export function portraitArt(value: string, identity: string) {
  const art = flameArt(value, identity, 32);
  const phase = shippedHash(identity) % 5000;
  const rgb = Number.parseInt(expandHex(art.color), 16);
  const pale = (rgb >> 16) * 0.3 + ((rgb >> 8) & 255) * 0.59 + (rgb & 255) * 0.11 > 225;
  return { ...art, phase, pale, eyeY: flameShapes[art.shape]!.eyeCenters[0]![1] };
}
