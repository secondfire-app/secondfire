import { creditsExhausted } from "@secondfire/contracts";
import { useBilling } from "../components/billing/SubscriptionGate";

/** What ran out and whether this person can buy more. Null while credits last, or without billing. */
export function useCreditsOut() {
  const { status } = useBilling();
  const what = creditsExhausted(status);
  return what && status ? { what, canAdd: status.canManage } : null;
}
