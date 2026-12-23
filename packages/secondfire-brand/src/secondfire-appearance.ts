import * as z from "zod";

/**
 * The definitive koala (owner decision, 17 November 2026): four ears, five noses, two fur tones.
 * Keys are the designer's stable shape keys; the order is the order the pickers show.
 */
export const SECONDFIRE_EARS = ["classiche", "piegate", "ciuffo", "alte"] as const;
export const SECONDFIRE_NOSES = ["classico", "largo", "lungo", "triangolo", "piccolo"] as const;
export const SECONDFIRE_FURS = ["chiaro", "medio"] as const;
export type SecondfireEars = (typeof SECONDFIRE_EARS)[number];
export type SecondfireNose = (typeof SECONDFIRE_NOSES)[number];
export type SecondfireFur = (typeof SECONDFIRE_FURS)[number];
// A type, not an interface: it is saved as JSON as it is.
export type SecondfireAppearance = {
  ears: SecondfireEars;
  nose: SecondfireNose;
  fur: SecondfireFur;
};

/** The shapes saved before 17 November 2026, and the shape each one is read as today. */
const SECONDFIRE_LEGACY_EARS = {
  classiche: "classiche",
  grandi: "ciuffo",
  punta: "piegate",
  piccole: "alte",
  basse: "piegate",
} as const satisfies Record<string, SecondfireEars>;
const SECONDFIRE_LEGACY_NOSES = {
  classico: "classico",
  rombo: "classico",
  largo: "largo",
  lungo: "lungo",
  triangolo: "triangolo",
  esagono: "classico",
  scudo: "triangolo",
  piccolo: "piccolo",
} as const satisfies Record<string, SecondfireNose>;

const EARS_READ: Record<string, SecondfireEars> = {
  ...SECONDFIRE_LEGACY_EARS,
  ...Object.fromEntries(SECONDFIRE_EARS.map((ears) => [ears, ears])),
};
const NOSES_READ: Record<string, SecondfireNose> = {
  ...SECONDFIRE_LEGACY_NOSES,
  ...Object.fromEntries(SECONDFIRE_NOSES.map((nose) => [nose, nose])),
};
const SAVED_EARS = Object.keys(EARS_READ) as [string, ...string[]];
const SAVED_NOSES = Object.keys(NOSES_READ) as [string, ...string[]];

/**
 * The one place a saved appearance becomes today's: old shapes map to the new ones and a
 * missing fur is light. Pure and idempotent; nothing is rewritten in the database.
 */
export function convertSecondfireAppearance(saved: {
  ears: string;
  nose: string;
  fur?: string | undefined;
}): SecondfireAppearance {
  return {
    ears: EARS_READ[saved.ears] ?? "classiche",
    nose: NOSES_READ[saved.nose] ?? "classico",
    fur: saved.fur === "medio" ? "medio" : "chiaro",
  };
}

/** Accepts both the old and the new keys (existing rows, imported archives, older apps). */
const SecondfireAppearanceSchema = z
  .object({
    ears: z.enum(SAVED_EARS),
    nose: z.enum(SAVED_NOSES),
    // A fur this version does not know (a newer server, an archive) is read as light: the
    // shapes stay. Unknown ears or nose drop the look, and the starting koala is drawn.
    fur: z.enum(SECONDFIRE_FURS).optional().catch("chiaro"),
  })
  .transform(convertSecondfireAppearance);

export const DEFAULT_SECONDFIRE_APPEARANCE: SecondfireAppearance = {
  ears: "classiche",
  nose: "classico",
  fur: "chiaro",
};

export function readSecondfireAppearance(value: unknown): SecondfireAppearance | undefined {
  const parsed = SecondfireAppearanceSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export const SecondfirePreferenceChange = z.union([
  z.strictObject({ theme: z.enum(["system", "light", "dark"]) }),
  /** What a plain send does while the bot works: wait in the queue, or go into the running turn. */
  z.strictObject({ chatSend: z.enum(["queue", "steer"]) }),
  z.strictObject({
    agentId: z.string().min(1).max(160),
    appearance: z.strictObject({
      ears: z.enum(SECONDFIRE_EARS),
      nose: z.enum(SECONDFIRE_NOSES),
      fur: z.enum(SECONDFIRE_FURS),
    }),
  }),
]);

export type SecondfirePreferenceChange = z.infer<typeof SecondfirePreferenceChange>;

export type SecondfirePreferences = {
  theme: "system" | "light" | "dark";
  agents: Record<string, SecondfireAppearance>;
  /** Absent from servers that predate the chat send queue: queue. */
  chatSend?: "queue" | "steer";
};
