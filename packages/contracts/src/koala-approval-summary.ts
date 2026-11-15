import { z } from "zod";

/** Deterministic, already redacted facts; each client supplies its own translated wording. */
export const KoalaApprovalSummarySchema = z.discriminatedUnion("kind", [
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
export type KoalaApprovalSummary = z.infer<typeof KoalaApprovalSummarySchema>;
