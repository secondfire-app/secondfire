import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026), experimental. In a space whose
 * switch is on agents no longer write the memory: they leave a note for the writer.
 */
export const KOALA_MEMORY_NOTE_TOOL = "nota_per_la_memoria";
/** A note is one fact, not a document. */
export const KOALA_MEMORY_NOTE_MAX_CHARS = 500;
/** Notes one turn may leave. */
export const KOALA_MEMORY_NOTES_PER_TURN = 5;

/**
 * The space switch «Scrittore unico della memoria» (experimental, off by default), in Settings →
 * Labs. Only the owner and administrators confirm the exact company model and receive suspension notices.
 */
const modelChoice = z.object({ connectionId: z.string().min(1), modelId: z.string().min(1) });
export const KoalaMemoryWriterSwitchSchema = z.object({
  enabled: z.boolean(),
  canManage: z.boolean(),
  lentByMe: z.boolean(), // Compatibility with clients before company assignments.
  modelChoice: modelChoice.nullable().optional(),
  choices: z.array(modelChoice.extend({ label: z.string() })).optional(),
  stopped: z.boolean().default(false),
});
/** The refusal to turn the switch on without a connected model. */
export const KOALA_MEMORY_WRITER_NEEDS_MODEL = "KOALA_WRITER_NEEDS_MODEL";
export type KoalaMemoryWriterSwitchDto = z.infer<typeof KoalaMemoryWriterSwitchSchema>;

/** What the one-time rewrite of the memory would change: numbers only, never a word. */
export const KoalaMemoryWriterPreviewCountsSchema = z.object({
  documents: z.number().int().nonnegative(),
  agentDocuments: z.number().int().nonnegative(),
  chatDocuments: z.number().int().nonnegative(),
  companyDocuments: z.number().int().nonnegative(),
  lines: z.number().int().nonnegative(),
  kept: z.number().int().nonnegative(),
  merged: z.number().int().nonnegative(),
  superseded: z.number().int().nonnegative(),
  toConfirm: z.number().int().nonnegative(),
  paragraphs: z.number().int().nonnegative(),
  bytesBefore: z.number().int().nonnegative(),
  bytesAfter: z.number().int().nonnegative(),
  incomplete: z.number().int().nonnegative(),
  modelCalls: z.number().int().nonnegative(),
  model: z.string().nullable(),
});
export const KoalaMemoryWriterPreviewSchema = z.object({
  status: z.enum(["requested", "running", "finished", "failed"]),
  counts: KoalaMemoryWriterPreviewCountsSchema.nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type KoalaMemoryWriterPreviewDto = z.infer<typeof KoalaMemoryWriterPreviewSchema>;
const preview = z.object({ preview: KoalaMemoryWriterPreviewSchema.nullable() });

export const koalaMemoryWriterContract = {
  get: oc.output(KoalaMemoryWriterSwitchSchema),
  set: oc
    .input(z.object({ enabled: z.boolean(), modelChoice: modelChoice.optional() }))
    .output(KoalaMemoryWriterSwitchSchema),
  /** The last count of the space; null when none was ever asked, or for who may not manage. */
  preview: oc.output(preview),
  requestPreview: oc.output(preview),
};
