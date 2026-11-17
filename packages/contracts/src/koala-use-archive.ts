import { z } from "zod";
import { Id } from "./ids.js";

export const KOALA_USE_ARCHIVE_TITLE = "Imported private archive";
export const KOALA_USE_ARCHIVE_KINDS = {
  memory_document: "memory",
  scratchpad_item: "scratchpad",
  ticket: "ticket",
  ticket_comment: "comment",
  artifact: "artifact",
} as const;
export const KoalaUseArchiveOriginSchema = z.object({
  chatScoped: z.literal(true),
  threadId: Id.nullable(),
  botId: Id.nullable(),
});
export type KoalaUseArchiveOrigin = z.infer<typeof KoalaUseArchiveOriginSchema>;
export const KoalaUseArchiveSkippedSchema = z.array(
  z.object({
    kind: z.enum(["memory", "scratchpad", "ticket", "comment", "artifact"]),
    count: z.number().int().positive(),
    reason: z.literal("agent_missing"),
  }),
);
export type KoalaUseArchiveSkipped = z.infer<typeof KoalaUseArchiveSkippedSchema>;
