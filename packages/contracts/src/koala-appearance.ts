import * as z from "zod";

/** Designer's stable shape keys; order defines the forty initial combinations. */
export const KOALA_EARS = ["classiche", "punta", "piccole", "grandi", "basse"] as const;
export const KOALA_NOSES = [
  "classico",
  "rombo",
  "largo",
  "lungo",
  "triangolo",
  "esagono",
  "scudo",
  "piccolo",
] as const;
export const KoalaAppearanceSchema = z.object({
  ears: z.enum(KOALA_EARS),
  nose: z.enum(KOALA_NOSES),
});
export type KoalaAppearance = z.infer<typeof KoalaAppearanceSchema>;

/** Called under the space creation lock; archived and permanently deleted bots count too. */
export function koalaAppearanceForIndex(index: number): KoalaAppearance {
  return { ears: KOALA_EARS[index % 5]!, nose: KOALA_NOSES[index % 8]! };
}

/** Missing pairs are backfilled once by the migration, never ranked in a filtered roster. */
export function readKoalaAppearance(value: unknown): KoalaAppearance | undefined {
  const parsed = KoalaAppearanceSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Fork policy: legacy renderer branches stay available for upstream merges, but are not mounted. */
export const KOALA_ONLY_AVATARS = true;
