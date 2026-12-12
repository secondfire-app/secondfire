import * as z from "zod";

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
const KOALA_LEGACY_EARS = {
  classiche: "classiche",
  grandi: "ciuffo",
  punta: "piegate",
  piccole: "alte",
  basse: "piegate",
} as const satisfies Record<string, KoalaEars>;
const KOALA_LEGACY_NOSES = {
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
const KoalaAppearanceSchema = z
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

export function readKoalaAppearance(value: unknown): KoalaAppearance | undefined {
  const parsed = KoalaAppearanceSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export const KoalaPreferenceChange = z.union([
  z.strictObject({ theme: z.enum(["system", "light", "dark"]) }),
  /** What a plain send does while the bot works: wait in the queue, or go into the running turn. */
  z.strictObject({ chatSend: z.enum(["queue", "steer"]) }),
  z.strictObject({
    agentId: z.string().min(1).max(160),
    appearance: z.strictObject({
      ears: z.enum(KOALA_EARS),
      nose: z.enum(KOALA_NOSES),
      fur: z.enum(KOALA_FURS),
    }),
  }),
]);

export type KoalaPreferenceChange = z.infer<typeof KoalaPreferenceChange>;

export type KoalaPreferences = {
  theme: "system" | "light" | "dark";
  agents: Record<string, KoalaAppearance>;
  /** Absent from servers that predate the chat send queue: queue. */
  chatSend?: "queue" | "steer";
};
