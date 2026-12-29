import { z } from "zod";
import type { BackgroundJob } from "../background-jobs.js";

/** Whose connection made a call's voice agents, kept with the job in case the call is deleted. */
export const phoneCallAgentOwner = z.object({
  userId: z.string().min(1),
  spaceId: z.string().min(1),
  provider: z.string().min(1),
});
export type PhoneCallAgentOwner = z.infer<typeof phoneCallAgentOwner>;

export function phoneCallAgentJobKey(callId: string): string {
  return `phone_call.agent:${callId}`;
}

export function phoneCallAgentJob(
  callId: string,
  agent: PhoneCallAgentOwner,
  availableAt: Date,
): BackgroundJob {
  return {
    name: "phone_call.recover",
    payload: { callId, agent },
    availableAt,
    replaceKey: phoneCallAgentJobKey(callId),
  };
}
