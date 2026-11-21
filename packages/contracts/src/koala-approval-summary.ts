import { z } from "zod";

/** Deterministic, already redacted facts; each client supplies its own translated wording. */
const legacySummary = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("email"),
    target: z.string(),
    subject: z.string().optional(),
    preview: z.string().optional(),
  }),
  z.object({ kind: z.literal("delete"), target: z.string() }),
  z.object({ kind: z.literal("request"), target: z.string() }),
  z.object({ kind: z.literal("service"), target: z.string() }),
  z.object({
    kind: z.literal("tool"),
    target: z.string(),
    server: z.string(),
    arguments: z.array(z.string()).max(3),
  }),
]);
// Keep old messages readable, but clients do not display unversioned inferred summaries.
export const KoalaApprovalSummarySchema = z.union([
  z.discriminatedUnion("kind", [
    z.object({
      version: z.literal(2),
      kind: z.literal("email"),
      target: z.string(),
      cc: z.string().optional(),
      subject: z.string(),
      preview: z.string(),
      omittedCharacters: z.number().int().nonnegative().optional(),
    }),
    z.object({ version: z.literal(2), kind: z.literal("delete"), target: z.string() }),
    z.object({
      version: z.literal(2),
      kind: z.literal("tool"),
      target: z.string(),
      server: z.string(),
    }),
    // Koala fork, collaudo 21/11/2026: what an agent sends Johnny when it calls him.
    z.object({
      version: z.literal(2),
      kind: z.literal("johnny"),
      problem: z.string(),
      evidence: z.string().optional(),
      links: z.string().optional(),
    }),
  ]),
  legacySummary,
]);
export type KoalaApprovalSummary = z.infer<typeof KoalaApprovalSummarySchema>;
