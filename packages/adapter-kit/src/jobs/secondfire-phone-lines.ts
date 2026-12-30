import type { BackgroundJob } from "../background-jobs.js";

/** The provider certainly bought nothing. After any other failure a number may have been bought. */
export class NoNumberBoughtError extends Error {
  override readonly name = "NoNumberBoughtError";
}

export const phoneLinePurchaseJobKey = (attemptId: string) => `phone_line.purchase:${attemptId}`;

/** Finds out what became of a phone number that was being bought, until that is settled. */
export function phoneLinePurchaseJob(
  { provider, attemptId }: { provider: string; attemptId: string },
  availableAt: Date,
): BackgroundJob {
  return {
    name: "phone_line.purchase",
    payload: { provider, attemptId },
    availableAt,
    replaceKey: phoneLinePurchaseJobKey(attemptId),
  };
}
