import type { BillingSubscriptionSnapshot } from "@secondfire/adapter-kit";

export function keepTrialReviewHold(
  snapshot: BillingSubscriptionSnapshot | null,
  previous: { subscriptionId: string | null; trialCardBlocked: boolean },
) {
  return previous.trialCardBlocked &&
    snapshot?.subscriptionId === previous.subscriptionId &&
    snapshot.status === "trialing" &&
    !snapshot.paidAt
    ? { ...snapshot, status: "paused" as const }
    : snapshot;
}
