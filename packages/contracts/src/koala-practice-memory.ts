import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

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
