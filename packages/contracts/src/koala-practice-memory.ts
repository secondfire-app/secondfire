import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";
import { KoalaDataLevelSchema } from "./koala-data-levels.js";

/**
 * Koala fork, memoria fase 2: the memory of a practice. Sources with versions and citable
 * passages; who may read or write is decided by the database barrier.
 */
export const KOALA_SOURCE_MAX_BYTES = 10 * 1024 * 1024;
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const KoalaSourceOriginSchema = z.enum(["person", "agent", "external"]);

export const KoalaSourceVersionSchema = z.object({
  id: Id,
  version: z.number().int().positive(),
  fileName: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  documentDate: Day.nullable(),
  receivedAt: IsoDate,
  broughtByName: z.string(),
  channel: z.enum(["upload", "email", "web", "agent"]),
  origin: KoalaSourceOriginSchema,
  extraction: z.enum(["done", "unsupported", "failed"]),
  revokedAt: IsoDate.nullable(),
  passageCount: z.number().int().nonnegative(),
});
export const KoalaSourceSchema = z.object({
  id: Id,
  practiceId: Id,
  title: z.string(),
  createdAt: IsoDate,
  revokedAt: IsoDate.nullable(),
  versions: z.array(KoalaSourceVersionSchema),
});
export type KoalaSourceDto = z.infer<typeof KoalaSourceSchema>;
export const KoalaCitationSchema = z.object({
  passageId: Id,
  practiceId: Id,
  sourceId: Id,
  sourceTitle: z.string(),
  versionId: Id,
  version: z.number().int().positive(),
  documentDate: Day.nullable(),
  receivedAt: IsoDate,
  broughtByName: z.string(),
  origin: KoalaSourceOriginSchema,
  ordinal: z.number().int().positive(),
  locator: z.string(),
  text: z.string(),
  textSha256: z.string(),
});
export type KoalaCitationDto = z.infer<typeof KoalaCitationSchema>;

export const practiceSourcesContract = {
  add: oc
    .input(
      z.object({
        practiceId: Id,
        sourceId: Id.optional(),
        title: z.string().trim().min(1).max(200).optional(),
        fileName: z.string().trim().min(1).max(255),
        mimeType: z.string().trim().min(1).max(255),
        // Base64 of at most KOALA_SOURCE_MAX_BYTES.
        contentBase64: z
          .string()
          .min(1)
          .max(Math.ceil(KOALA_SOURCE_MAX_BYTES / 3) * 4),
        documentDate: Day.optional(),
        /** Koala fork, livelli: the level the person chose; absent means Privato. */
        level: KoalaDataLevelSchema.optional(),
      }),
    )
    .output(
      z.object({
        sourceId: Id,
        versionId: Id,
        version: z.number().int().positive(),
        extraction: z.enum(["done", "unsupported", "failed"]),
        passageCount: z.number().int().nonnegative(),
      }),
    ),
  list: oc
    .input(z.object({ practiceId: Id }))
    .output(z.object({ sources: z.array(KoalaSourceSchema) })),
  passages: oc
    .input(z.object({ versionId: Id }))
    .output(z.object({ passages: z.array(KoalaCitationSchema) })),
  cite: oc.input(z.object({ passageId: Id })).output(z.object({ citation: KoalaCitationSchema })),
  file: oc
    .input(z.object({ versionId: Id }))
    .output(z.object({ fileName: z.string(), mimeType: z.string(), contentBase64: z.string() })),
};

export const KoalaFactStatusSchema = z.enum([
  "proposed",
  "confirmed",
  "rejected",
  "active",
  "superseded",
  "revoked",
]);
export const KoalaFactSchema = z.object({
  id: Id,
  lineageId: Id,
  version: z.number().int().positive(),
  practiceId: Id.nullable(),
  clientId: Id.nullable(),
  botId: Id.nullable(),
  userId: Id.nullable(),
  subject: z.string(),
  statement: z.string(),
  value: z.string().nullable(),
  /** When the fact is true in the world. */
  validFrom: IsoDate.nullable(),
  validTo: IsoDate.nullable(),
  /** When Koala learned it. */
  learnedAt: IsoDate,
  origin: KoalaSourceOriginSchema,
  status: KoalaFactStatusSchema,
  confirmedAt: IsoDate.nullable(),
  activatedAt: IsoDate.nullable(),
  supersededAt: IsoDate.nullable(),
  supersededById: Id.nullable(),
  openConflictId: Id.nullable(),
  citations: z.array(KoalaCitationSchema),
});
export type KoalaFactDto = z.infer<typeof KoalaFactSchema>;
export const KoalaConflictSchema = z.object({
  id: Id,
  practiceId: Id.nullable(),
  subject: z.string(),
  status: z.enum(["open", "resolved"]),
  openedAt: IsoDate,
  resolvedAt: IsoDate.nullable(),
  resolvedByFactId: Id.nullable(),
  factIds: z.array(Id),
});
export const KoalaDerivationSchema = z.object({
  id: Id,
  practiceId: Id.nullable(),
  botId: Id.nullable(),
  kind: z.enum(["summary", "fingerprint", "link", "lesson"]),
  content: z.string(),
  createdAt: IsoDate,
  from: z.array(
    z.object({
      kind: z.enum(["source", "version", "passage", "fact", "derivation", "episode"]),
      id: Id,
    }),
  ),
});
const PracticeOrSpace = Id.nullable();
const FactText = {
  statement: z.string().trim().min(1).max(2000),
  value: z.string().trim().min(1).max(500).optional(),
  validFrom: IsoDate.optional(),
  validTo: IsoDate.optional(),
  citations: z.array(Id).max(20).optional(),
};
const FactOut = z.object({ fact: KoalaFactSchema });

export const practiceFactsContract = {
  list: oc
    .input(z.object({ practiceId: PracticeOrSpace }))
    .output(z.object({ facts: z.array(KoalaFactSchema) })),
  /** «Qual è il valore di oggi?» */
  current: oc
    .input(z.object({ practiceId: PracticeOrSpace, subject: z.string().max(200).optional() }))
    .output(z.object({ facts: z.array(KoalaFactSchema) })),
  /** «Cosa sapevamo il <data>?» */
  knownAt: oc
    .input(
      z.object({
        practiceId: PracticeOrSpace,
        knownAt: IsoDate,
        validAt: IsoDate.optional(),
        subject: z.string().max(200).optional(),
      }),
    )
    .output(z.object({ facts: z.array(KoalaFactSchema) })),
  /** A person puts a fact forward; it waits for confirmation like any other. */
  propose: oc
    .input(
      z.object({
        practiceId: PracticeOrSpace,
        subject: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,199}$/),
        ...FactText,
      }),
    )
    .output(z.object({ fact: KoalaFactSchema, conflictId: Id.nullable() })),
  confirm: oc.input(z.object({ factId: Id })).output(FactOut),
  reject: oc.input(z.object({ factId: Id })).output(FactOut),
  correct: oc
    .input(z.object({ factId: Id, ...FactText }))
    .output(z.object({ fact: KoalaFactSchema, resolvedConflictId: Id.nullable() })),
  conflicts: oc
    .input(z.object({ practiceId: PracticeOrSpace, includeResolved: z.boolean().optional() }))
    .output(z.object({ conflicts: z.array(KoalaConflictSchema) })),
  derivations: oc
    .input(z.object({ practiceId: PracticeOrSpace }))
    .output(z.object({ derivations: z.array(KoalaDerivationSchema) })),
  revoke: oc
    .input(
      z.object({
        kind: z.enum(["source", "version", "fact", "derivation", "episode"]),
        id: Id,
        reason: z.string().trim().min(1).max(500),
      }),
    )
    .output(z.object({ revoked: z.array(z.object({ kind: z.string(), id: Id })) })),
};

export const KoalaEpisodeSchema = z.object({
  id: Id,
  practiceId: Id,
  clientId: Id.nullable(),
  botId: Id.nullable(),
  userId: Id.nullable(),
  runId: Id.nullable(),
  externalEffectId: Id.nullable(),
  receiptId: Id.nullable(),
  outcomeOfId: Id.nullable(),
  kind: z.enum(["decision", "action", "outcome"]),
  title: z.string(),
  summary: z.string(),
  occurredAt: IsoDate,
  learnedAt: IsoDate,
  origin: z.enum(["person", "agent"]),
  citations: z.array(KoalaCitationSchema),
  from: KoalaDerivationSchema.shape.from,
});
export type KoalaEpisodeDto = z.infer<typeof KoalaEpisodeSchema>;
const EpisodeText = {
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(2000),
  citations: z.array(Id).max(20).optional(),
};

export const practiceEpisodesContract = {
  list: oc
    .input(z.object({ practiceId: Id }))
    .output(z.object({ episodes: z.array(KoalaEpisodeSchema) })),
  /** A decision or an action a person records in the practice. */
  record: oc
    .input(
      z.object({
        practiceId: Id,
        kind: z.enum(["decision", "action", "outcome"]),
        occurredAt: IsoDate.optional(),
        outcomeOfId: Id.optional(),
        ...EpisodeText,
      }),
    )
    .output(z.object({ episode: KoalaEpisodeSchema })),
  /** The episode of an entry of the action log, and its outcome once it ended. */
  fromAction: oc
    .input(z.object({ practiceId: Id, externalEffectId: Id, ...EpisodeText }))
    .output(z.object({ episodes: z.array(KoalaEpisodeSchema) })),
  fromReceipt: oc
    .input(
      z.object({
        practiceId: Id,
        receiptId: Id,
        summary: EpisodeText.summary,
        citations: EpisodeText.citations,
      }),
    )
    .output(z.object({ episode: KoalaEpisodeSchema })),
};
