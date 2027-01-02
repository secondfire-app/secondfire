import type { BillingSubscriptionSnapshot } from "@secondfire/adapter-kit";
import { getLogger } from "@secondfire/logging";

export function holdTrialForReview(customerId: string, snapshot: BillingSubscriptionSnapshot) {
  getLogger().warn("Trial card blocked pending billing review", {
    "billing.customer_id": customerId,
    "billing.subscription_id": snapshot.subscriptionId,
  });
  // Keep the subscription reference so checkout cannot open a second subscription.
  return { snapshot: { ...snapshot, status: "paused" as const }, trialCardBlocked: true };
}
