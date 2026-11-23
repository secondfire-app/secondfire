import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/**
 * Koala fork, custode della memoria: the switch in Space settings, the register of its runs and
 * the review requests it files in the «Da rivedere» section of the Memoria page.
 *
 * Memoria pulita (23/11/2026): the cleanings it makes (duplicates and superseded entries removed
 * from a memory document, an identical copy of a sheet deleted), each with what was removed and a
 * way to bring it back, and a read-only preview that only counts.
 */
export const KoalaKeeperRequestKindSchema = z.enum(["contradiction", "stale", "orphan", "rule"]);
export type KoalaKeeperRequestKind = z.infer<typeof KoalaKeeperRequestKindSchema>;
export const KoalaKeeperExitSchema = z.enum(["goal", "budget", "no_progress"]);
export type KoalaKeeperExit = z.infer<typeof KoalaKeeperExitSchema>;

export const KoalaKeeperSourceSchema = z.object({
  path: z.string(),
  revision: z.string().nullable(),
  quote: z.string().nullable(),
});
export type KoalaKeeperSourceDto = z.infer<typeof KoalaKeeperSourceSchema>;

/** How a memory document is named to a person: whose notes, of which chat. Never its raw path. */
export const KoalaMemoryDocumentLabelSchema = z.object({
  /** The agent whose notes these are; null for a common document, or an agent hidden from you. */
  botName: z.string().nullable(),
  scope: z.enum(["bot", "user"]),
  /** The document's name, without the reserved folder of a chat. */
  name: z.string(),
  /** The chat the notes belong to, when they are the notes of one chat. */
  chatTitle: z.string().nullable(),
});
export type KoalaMemoryDocumentLabel = z.infer<typeof KoalaMemoryDocumentLabelSchema>;

export const KoalaKeeperRequestSchema = z.object({
  id: Id,
  kind: KoalaKeeperRequestKindSchema,
  first: KoalaKeeperSourceSchema,
  second: KoalaKeeperSourceSchema.nullable(),
  /** Set when the two passages are entries of one memory document, not sheets. */
  document: KoalaMemoryDocumentLabelSchema.nullable(),
  question: z.string(),
  botId: Id.nullable(),
  /** The agent of a proposed rule, when this person may see it. */
  botName: z.string().nullable(),
  situation: z.string().nullable(),
  proposedRule: z.string().nullable(),
  createdAt: IsoDate,
});
export type KoalaKeeperRequestDto = z.infer<typeof KoalaKeeperRequestSchema>;

const Count = z.number().int().min(0);

/** One cleaning: what went and why. «Riporta indietro» undoes exactly this one. */
export const KoalaMemoryCleaningSchema = z.object({
  id: Id,
  target: z.enum(["document", "sheet"]),
  /** The deleted sheet, or the document's name. */
  path: z.string(),
  document: KoalaMemoryDocumentLabelSchema.nullable(),
  /** For a deleted sheet: the identical sheet that stays. */
  original: z.string().nullable(),
  removedCount: Count,
  rewrittenCount: Count,
  bytesBefore: Count,
  bytesAfter: Count,
  removed: z.array(
    z.object({
      text: z.string(),
      reason: z.enum(["duplicate", "superseded"]),
      /** The entry that stays in its place. */
      kept: z.string(),
    }),
  ),
  createdAt: IsoDate,
});
export type KoalaMemoryCleaningDto = z.infer<typeof KoalaMemoryCleaningSchema>;

/** A preview's counts for one agent: no word of any document. */
export const KoalaKeeperPreviewRowSchema = z.object({
  /** Null gathers the common documents of the space. */
  botId: Id.nullable(),
  botName: z.string().nullable(),
  documents: Count,
  bytes: Count,
  entries: Count,
  removable: Count,
  /** Of the removable: entries said twice, and entries with a newer value. */
  duplicates: Count,
  superseded: Count,
  /** Questions the cleaning would open in «Da rivedere». */
  questions: Count,
  rewritable: Count,
  bytesAfter: Count,
  /** Documents the ceiling of model calls did not reach. */
  incomplete: Count,
});
export const KoalaKeeperPreviewSchema = z.object({
  id: Id,
  status: z.enum(["requested", "running", "finished", "failed", "stopped"]),
  reason: z.string().nullable(),
  modelCalls: Count,
  model: z.string().nullable(),
  startedAt: IsoDate,
  finishedAt: IsoDate.nullable(),
  rows: z.array(KoalaKeeperPreviewRowSchema),
});
export type KoalaKeeperPreviewDto = z.infer<typeof KoalaKeeperPreviewSchema>;

export const KoalaKeeperRunSchema = z.object({
  id: Id,
  kind: z.enum(["nightly", "weekly", "cap"]),
  runDate: z.string(),
  status: z.enum(["running", "finished", "failed", "stopped"]),
  exit: KoalaKeeperExitSchema.nullable(),
  reason: z.string().nullable(),
  rounds: Count,
  modelCalls: Count,
  model: z.string().nullable(),
  looked: z.array(z.string()),
  fixed: z.array(z.object({ kind: z.string(), path: z.string(), target: z.string().optional() })),
  asked: z.array(z.object({ kind: KoalaKeeperRequestKindSchema, path: z.string() })),
  broken: z.array(z.object({ path: z.string(), target: z.string() })),
  gatewayDecisions: Count,
  startedAt: IsoDate,
  finishedAt: IsoDate.nullable(),
});
export type KoalaKeeperRunDto = z.infer<typeof KoalaKeeperRunSchema>;

export const KoalaKeeperStatusSchema = z.object({
  /** Every space has memory documents to keep clean; the sheets are kept where they exist. */
  available: z.boolean(),
  enabled: z.boolean(),
  /**
   * The cleaning's own switch: with it the keeper removes duplicates and superseded entries from
   * the notes and deletes identical copies of sheets. Off until a person turns it on.
   */
  cleaning: z.boolean(),
  /** Owner or company administrator: may turn it on and read the register. */
  canManage: z.boolean(),
  /** The register's last run, for those who may read it. */
  lastRun: KoalaKeeperRunSchema.nullable(),
  /** The last read-only preview of the cleaning, for those who may read the register. */
  lastPreview: KoalaKeeperPreviewSchema.nullable(),
});
export type KoalaKeeperStatus = z.infer<typeof KoalaKeeperStatusSchema>;

export const koalaMemoryKeeperContract = {
  status: oc.output(KoalaKeeperStatusSchema),
  setEnabled: oc.input(z.object({ enabled: z.boolean() })).output(KoalaKeeperStatusSchema),
  /** Owner and administrators: turns the cleaning of notes and identical sheets on or off. */
  setCleaning: oc.input(z.object({ enabled: z.boolean() })).output(KoalaKeeperStatusSchema),
  /** A light read for the sidebar: how many questions wait for a person. */
  summary: oc.output(z.object({ open: Count })),
  requests: oc.output(z.object({ requests: z.array(KoalaKeeperRequestSchema) })),
  /**
   * A person's answer: «Fatto» (they fixed it), «Lascia così» (it stays as it is), or, for a
   * proposed rule, «Conferma», which saves it through «Correggi e ricorda».
   */
  resolve: oc
    .input(z.object({ id: Id, answer: z.enum(["done", "kept", "confirmed"]) }))
    .output(z.object({ ok: z.literal(true), checkId: Id.nullable() })),
  /** The cleanings of the last 30 days this person may see and can still bring back. */
  cleanings: oc.output(z.object({ cleanings: z.array(KoalaMemoryCleaningSchema) })),
  /**
   * «Riporta indietro»: the document returns to what it was before that cleaning (or, if it has
   * changed since, gets the removed entries back at the end); a deleted sheet is put back.
   */
  undoCleaning: oc.input(z.object({ id: Id })).output(
    z.object({
      ok: z.literal(true),
      mode: z.enum(["restored", "readded"]),
      /** Links of other sheets left on the sheet that stayed, because those sheets changed. */
      linksLeft: Count,
    }),
  ),
  /** Owner and administrators: asks for a read-only preview. It counts and changes nothing. */
  startPreview: oc.output(KoalaKeeperStatusSchema),
};
