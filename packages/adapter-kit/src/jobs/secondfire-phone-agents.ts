import { z } from "zod";
import type { BackgroundJob } from "../background-jobs.js";

/** Whose connection made a call's voice agents, kept with the job in case the call is deleted. */
export const phoneCallAgentOwner = z.object({
  userId: z.string().min(1),
  spaceId: z.string().min(1),
  provider: z.string().min(1),
  /** Known once it is made. Any other agent of the call is found by name. */
  agentId: z.string().min(1).optional(),
});
export type PhoneCallAgentOwner = z.infer<typeof phoneCallAgentOwner>;

export function phoneCallAgentJob(
  callId: string,
  agent: PhoneCallAgentOwner,
  availableAt: Date,
): BackgroundJob {
  return {
    name: "phone_call.recover",
    payload: { callId, agent },
    availableAt,
    replaceKey: `phone_call.agent:${callId}`,
  };
}
