import type { BackgroundJob } from "../background-jobs.js";

export const phoneCallAgentJobKey = (attemptId: string) => `phone_call.agent:${attemptId}`;

/**
 * Removes the voice agent of one attempt at a call once the call is over. The task has a name of
 * its own, so a worker of an earlier release leaves it queued instead of taking it for a recovery.
 */
export function phoneCallAgentJob(
  callId: string,
  attemptId: string,
  availableAt: Date,
): BackgroundJob {
  return {
    name: "phone_call.agent",
    payload: { callId, attemptId },
    availableAt,
    replaceKey: phoneCallAgentJobKey(attemptId),
  };
}
