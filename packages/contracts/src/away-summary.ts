import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";
import { KoalaAppearanceSchema } from "./koala-appearance.js";
import type { RunTrigger } from "./runs/runs.js";

/**
 * Koala fork: finished or failed work only when it was delivered without an operator starting it
 * in the UI. What waits for the person's answer is listed whoever started it.
 */
export const AWAY_SUMMARY_TRIGGERS = [
  "routine",
  "webhook",
  "messaging",
  "bot_message",
  "spawn",
  "follow_up",
] as const satisfies readonly RunTrigger[];
export function isAwaySummaryTrigger(trigger: string, sourceRole?: string | null): boolean {
  return (
    AWAY_SUMMARY_TRIGGERS.some((allowed) => allowed === trigger) &&
    (trigger !== "follow_up" || sourceRole === "bot")
  );
}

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
  hasAttachment: z.boolean(),
  occurredAt: IsoDate,
  threadId: Id,
  groupId: Id.nullable(),
  groupName: z.string().nullable(),
  messageId: Id.nullable(),
});
export type AwaySummaryRow = z.infer<typeof AwaySummaryRowSchema>;
export const AwaySummarySchema = z.object({
  since: IsoDate,
  asOf: IsoDate,
  hasMore: z.boolean(),
  rows: z.array(AwaySummaryRowSchema).max(200),
});
export type AwaySummary = z.infer<typeof AwaySummarySchema>;
export const awaySummaryContract = {
  get: oc.output(AwaySummarySchema),
  acknowledge: oc.input(z.object({ asOf: IsoDate })).output(AwaySummarySchema),
};
