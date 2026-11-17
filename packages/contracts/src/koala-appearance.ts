import * as z from "zod";
import { BOT_COLOR_LIST } from "./bot-avatar.js";

/**
 * The definitive koala (owner decision, 17 November 2026): four ears, five noses, two fur tones.
 * Keys are the designer's stable shape keys; the order is the order the pickers show.
 */
export const KOALA_EARS = ["classiche", "piegate", "ciuffo", "alte"] as const;
export const KOALA_NOSES = ["classico", "largo", "lungo", "triangolo", "piccolo"] as const;
export const KOALA_FURS = ["chiaro", "medio"] as const;
export type KoalaEars = (typeof KOALA_EARS)[number];
export type KoalaNose = (typeof KOALA_NOSES)[number];
export type KoalaFur = (typeof KOALA_FURS)[number];
// A type, not an interface: it is saved as JSON as it is.
export type KoalaAppearance = {
  ears: KoalaEars;
  nose: KoalaNose;
  fur: KoalaFur;
};

/** The shapes saved before 17 November 2026, and the shape each one is read as today. */
export const KOALA_LEGACY_EARS = {
  classiche: "classiche",
  grandi: "ciuffo",
  punta: "piegate",
  piccole: "alte",
  basse: "piegate",
} as const satisfies Record<string, KoalaEars>;
export const KOALA_LEGACY_NOSES = {
  classico: "classico",
  rombo: "classico",
  largo: "largo",
  lungo: "lungo",
  triangolo: "triangolo",
  esagono: "classico",
  scudo: "triangolo",
  piccolo: "piccolo",
} as const satisfies Record<string, KoalaNose>;

const EARS_READ: Record<string, KoalaEars> = {
  ...KOALA_LEGACY_EARS,
  ...Object.fromEntries(KOALA_EARS.map((ears) => [ears, ears])),
};
const NOSES_READ: Record<string, KoalaNose> = {
  ...KOALA_LEGACY_NOSES,
  ...Object.fromEntries(KOALA_NOSES.map((nose) => [nose, nose])),
};
const SAVED_EARS = Object.keys(EARS_READ) as [string, ...string[]];
const SAVED_NOSES = Object.keys(NOSES_READ) as [string, ...string[]];

/**
 * The one place a saved appearance becomes today's: old shapes map to the new ones and a
 * missing fur is light. Pure and idempotent; nothing is rewritten in the database.
 */
export function convertKoalaAppearance(saved: {
  ears: string;
  nose: string;
  fur?: string | undefined;
}): KoalaAppearance {
  return {
    ears: EARS_READ[saved.ears] ?? "classiche",
    nose: NOSES_READ[saved.nose] ?? "classico",
    fur: saved.fur === "medio" ? "medio" : "chiaro",
  };
}

/** Accepts both the old and the new keys (existing rows, imported archives, older apps). */
export const KoalaAppearanceSchema = z
  .object({
    ears: z.enum(SAVED_EARS),
    nose: z.enum(SAVED_NOSES),
    // A fur this version does not know (a newer server, an archive) is read as light: the
    // shapes stay. Unknown ears or nose drop the look, and the starting koala is drawn.
    fur: z.enum(KOALA_FURS).optional().catch("chiaro"),
  })
  .transform(convertKoalaAppearance);

export const DEFAULT_KOALA_APPEARANCE: KoalaAppearance = {
  ears: "classiche",
  nose: "classico",
  fur: "chiaro",
};

/** A deterministic walk over the twenty ear and nose pairs, for previews and fallbacks. */
export function koalaAppearanceForIndex(index: number): KoalaAppearance {
  return {
    ears: KOALA_EARS[index % KOALA_EARS.length]!,
    nose: KOALA_NOSES[index % KOALA_NOSES.length]!,
    fur: "chiaro",
  };
}

export function readKoalaAppearance(value: unknown): KoalaAppearance | undefined {
  const parsed = KoalaAppearanceSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** On medium fur these noses do not stand out enough, so they cannot be chosen there. */
export const KOALA_MEDIUM_FUR_BLOCKED_COLOR_IDS: readonly string[] = ["gray", "green", "cyan"];

/** The palette id of a saved bot color (current or earlier hex, with or without a shape suffix). */
export function koalaColorId(color: string | null | undefined): string | undefined {
  const hex = color?.split("::")[0]?.toLowerCase();
  if (!hex) return undefined;
  return BOT_COLOR_LIST.find(
    (option) => option.hex.toLowerCase() === hex || option.previousHex?.toLowerCase() === hex,
  )?.id;
}

export function koalaFurAllowsColor(fur: KoalaFur, color: string | null | undefined): boolean {
  if (fur !== "medio") return true;
  const id = koalaColorId(color);
  return id === undefined || !KOALA_MEDIUM_FUR_BLOCKED_COLOR_IDS.includes(id);
}

/** The color always wins: medium fur falls back to light when the color is not allowed on it. */
export function koalaAppearanceForColor(
  appearance: KoalaAppearance,
  color: string | null | undefined,
): KoalaAppearance {
  return koalaFurAllowsColor(appearance.fur, color) ? appearance : { ...appearance, fur: "chiaro" };
}

/** Two koalas look the same when ears, nose, fur and color all match. */
export function koalaLookKey(appearance: KoalaAppearance, color: string | null | undefined) {
  const shown = koalaAppearanceForColor(appearance, color);
  const tint = koalaColorId(color) ?? color?.split("::")[0]?.toLowerCase() ?? "";
  return `${shown.ears}/${shown.nose}/${shown.fur}/${tint}`;
}

/**
 * Agents converted from the old shapes can end up identical. Among agents of one company,
 * oldest first, a later twin of an earlier look moves to medium fur when its color allows it;
 * otherwise it stays as it is. Colors never change. Returns the ids that move to medium fur.
 */
export function koalaConversionTwins(
  bots: readonly { id: string; koalaAppearance?: unknown; color?: string | null }[],
): string[] {
  const seen = new Set<string>();
  const moved: string[] = [];
  for (const bot of bots) {
    const appearance = readKoalaAppearance(bot.koalaAppearance);
    if (!appearance) continue;
    const key = koalaLookKey(appearance, bot.color);
    if (!seen.has(key)) {
      seen.add(key);
      continue;
    }
    const medium = { ...appearance, fur: "medio" } as const;
    const mediumKey = koalaLookKey(medium, bot.color);
    if (appearance.fur === "chiaro" && koalaFurAllowsColor("medio", bot.color)) {
      if (!seen.has(mediumKey)) moved.push(bot.id);
      seen.add(mediumKey);
    }
  }
  return moved;
}

/** Fork policy: legacy renderer branches stay available for upstream merges, but are not mounted. */
export const KOALA_ONLY_AVATARS = true;

/**
 * What an update saves, if anything: a chosen look is saved in today's format, and a color that
 * medium fur does not allow brings the fur back to light. The color is never changed here.
 */
export function koalaAppearanceUpdate(
  saved: { koalaAppearance?: KoalaAppearance; color?: string | null },
  next: { koalaAppearance?: KoalaAppearance; color?: string | null },
): KoalaAppearance | undefined {
  const appearance = next.koalaAppearance ?? saved.koalaAppearance;
  if (!appearance) return undefined;
  const allowed = koalaAppearanceForColor(appearance, next.color ?? saved.color);
  return next.koalaAppearance || allowed !== appearance ? allowed : undefined;
}
