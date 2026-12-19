import * as z from "zod";
import { Id } from "../ids.js";

/** Pending bot computer action awaiting explicit Confirm or Stop in Freefall mode. */
export const ComputerProposalSchema = z.object({
  approvalEffectId: Id,
  runId: Id,
  threadId: Id,
  messageId: Id,
  text: z.string(),
  detail: z.string().optional(),
  detailFormat: z.enum(["text", "code"]).optional(),
});
export type ComputerProposal = z.infer<typeof ComputerProposalSchema>;
