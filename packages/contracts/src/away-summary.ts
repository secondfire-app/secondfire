import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";
import { KoalaAppearanceSchema } from "./koala-appearance.js";

export const AwaySummaryTaskSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("request"), text: z.string() }),
  z.object({ kind: z.literal("handoff"), from: z.string(), text: z.string() }),
  z.object({ kind: z.literal("message"), from: z.string() }),
]);
export const AwaySummaryRowSchema = z.object({
  runId: Id,
  botId: Id,
  botName: z.string(),
  color: z.string(),
  koalaAppearance: KoalaAppearanceSchema.nullable(),
  group: z.enum(["waiting", "failed", "done"]),
  task: AwaySummaryTaskSchema,
  preview: z.string(),
  occurredAt: IsoDate,
  threadId: Id,
  groupId: Id.nullable(),
  groupName: z.string().nullable(),
  messageId: Id.nullable(),
});
export type AwaySummaryRow = z.infer<typeof AwaySummaryRowSchema>;
export const AwaySummarySchema = z.object({
  since: IsoDate,
  rows: z.array(AwaySummaryRowSchema).max(200),
});
export type AwaySummary = z.infer<typeof AwaySummarySchema>;
export const awaySummaryContract = {
  get: oc.output(AwaySummarySchema),
  acknowledge: oc.output(AwaySummarySchema),
};
