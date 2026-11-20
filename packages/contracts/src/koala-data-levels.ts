import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/**
 * Koala fork, livelli di riservatezza (decisioni di Jack del 20/11/2026, riportate dall'owner).
 * Three levels, in this order: Pubblico < Privato < Riservato. The person who uploads a document
 * chooses its level; a document of unknown level, or one that arrived without a person (email,
 * WhatsApp, web, an agent), is Privato. A model call carries the highest level of everything it
 * sends; Koala Gateway records it and applies the space's rule for that level.
 */
export const KOALA_DATA_LEVELS = ["pubblico", "privato", "riservato"] as const;
export const KoalaDataLevelSchema = z.enum(KOALA_DATA_LEVELS);
export type KoalaDataLevel = z.infer<typeof KoalaDataLevelSchema>;

/** The level of a document nobody labelled, and the floor of anything sent without a level. */
export const KOALA_DEFAULT_DATA_LEVEL: KoalaDataLevel = "privato";

export function koalaDataLevelRank(level: KoalaDataLevel): number {
  return KOALA_DATA_LEVELS.indexOf(level);
}

/** Reads a stored or received value; anything unknown counts as the default (Privato). */
export function koalaDataLevel(value: unknown): KoalaDataLevel {
  return KoalaDataLevelSchema.safeParse(value).data ?? KOALA_DEFAULT_DATA_LEVEL;
}

/** The highest of the given levels; with none, the default. */
export function koalaMaxDataLevel(levels: Iterable<KoalaDataLevel | null | undefined>) {
  let highest: KoalaDataLevel | undefined;
  for (const level of levels) {
    if (!level) continue;
    if (!highest || koalaDataLevelRank(level) > koalaDataLevelRank(highest)) highest = level;
  }
  return highest ?? KOALA_DEFAULT_DATA_LEVEL;
}

export const KoalaDataLevelEventSchema = z.object({
  fromLevel: KoalaDataLevelSchema.nullable(),
  toLevel: KoalaDataLevelSchema,
  actorName: z.string(),
  createdAt: IsoDate,
});
export type KoalaDataLevelEventDto = z.infer<typeof KoalaDataLevelEventSchema>;

export const KoalaDocumentLevelSchema = z.object({
  artifactId: Id,
  level: KoalaDataLevelSchema,
  /** False when nobody chose it: the document is Privato because its level is unknown. */
  chosen: z.boolean(),
  /** The uploader, the owner and the company administrators may change it. */
  canChange: z.boolean(),
  events: z.array(KoalaDataLevelEventSchema),
});
export type KoalaDocumentLevelDto = z.infer<typeof KoalaDocumentLevelSchema>;

/** Provider ids as Koala Gateway names them (for example `anthropic`, `openai-codex`, `xai`). */
const ProviderId = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
export const KoalaLevelRuleSchema = z.object({
  level: KoalaDataLevelSchema,
  /** Null: every provider Koala Gateway already admits. Otherwise only these. */
  providers: z.array(ProviderId).max(64).nullable(),
  euOnly: z.boolean(),
  updatedAt: IsoDate,
});
export type KoalaLevelRuleDto = z.infer<typeof KoalaLevelRuleSchema>;

export const koalaDataLevelsContract = {
  document: oc.input(z.object({ artifactId: Id })).output(KoalaDocumentLevelSchema),
  change: oc
    .input(z.object({ artifactId: Id, level: KoalaDataLevelSchema }))
    .output(KoalaDocumentLevelSchema),
  rules: oc.input(z.object({})).output(
    z.object({
      rules: z.array(KoalaLevelRuleSchema),
      /** Only the owner and the company administrators. */
      canChange: z.boolean(),
    }),
  ),
  updateRule: oc
    .input(
      z.object({
        level: KoalaDataLevelSchema,
        providers: z.array(ProviderId).max(64).nullable(),
        euOnly: z.boolean(),
      }),
    )
    .output(KoalaLevelRuleSchema),
};
