import { z } from "zod";
import {
  encodeStripeForm,
  mapStripeSubscriptionStatus,
  StripeBillingProvider,
} from "./stripe-billing.js";

const readSubscription = z.object({
  status: z.string(),
  customer: z.union([z.string(), z.object({ id: z.string() })]).nullable(),
  latest_invoice: z
    .union([
      z.string(),
      z.object({
        status: z.string().nullish(),
        total: z.number().nullish(),
      }),
    ])
    .nullish(),
});

type StripeCaller = Pick<StripeBillingProvider, "request" | "rethrowUnlessEnded">;

/** Cancels one unpaid trial and leaves every other plan alone. */
async function cancelOneUnpaidStripeTrial(
  customerId: string,
  subscriptionId: string,
  billing: StripeCaller,
): Promise<boolean> {
  const query = encodeStripeForm({ expand: ["latest_invoice"] });
  const fresh = readSubscription.parse(
    await billing.request(
      "GET",
      `/v1/subscriptions/${encodeURIComponent(subscriptionId)}?${query}`,
    ),
  );
  const owner = typeof fresh.customer === "string" ? fresh.customer : fresh.customer?.id;
  const invoice = fresh.latest_invoice;
  const paid =
    typeof invoice === "object" && invoice?.status === "paid" && (invoice.total ?? 0) > 0;
  if (owner !== customerId || mapStripeSubscriptionStatus(fresh.status) !== "trialing" || paid) {
    return false;
  }
  try {
    await billing.request("DELETE", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
  } catch (error) {
    await billing.rethrowUnlessEnded(error, customerId, subscriptionId);
  }
  return true;
}

StripeBillingProvider.prototype.cancelUnpaidTrial = function (
  this: StripeCaller,
  customerId: string,
  subscriptionId: string,
) {
  return cancelOneUnpaidStripeTrial(customerId, subscriptionId, this);
};

declare module "./stripe-billing.js" {
  interface StripeBillingProvider {
    cancelUnpaidTrial(customerId: string, subscriptionId: string): Promise<boolean>;
  }
}
