import type { BillingProvider, BillingSubscriptionSnapshot } from "@secondfire/adapter-kit";
import { holdTrialForReview } from "./secondfire-trial-review.js"; // SECONDFIRE: blocked-trial

const CARD_FUNDINGS = new Set(["credit", "debit", "prepaid", "unknown"]);
const COUNTRY_CODE = /^[a-z]{2}$/;

/**
 * One card rule for `BILLING_BLOCKED_TRIAL_CARDS`. A card is blocked when every specified field
 * equals the card's reported attribute.
 */
export interface BlockedTrialCardRule {
  brand?: string;
  funding?: string;
  country?: string;
}

/**
 * Parses `BILLING_BLOCKED_TRIAL_CARDS` into rules. Entries are comma- or whitespace-separated;
 * within an entry, `:` combines predicates (AND). Two-letter codes test `country`, funding words
 * (`credit`, `debit`, `prepaid`, `unknown`) test `funding`, and other tokens test `brand`.
 */
export function parseBlockedTrialCards(value: string | undefined): BlockedTrialCardRule[] {
  const rules: BlockedTrialCardRule[] = [];
  for (const entry of (value ?? "").split(/[\s,]+/)) {
    const tokens = entry
      .split(":")
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) continue;
    const rule: BlockedTrialCardRule = {};
    for (const token of tokens) {
      if (CARD_FUNDINGS.has(token)) rule.funding = token;
      else if (COUNTRY_CODE.test(token)) rule.country = token.toUpperCase();
      else rule.brand = token;
    }
    if (rule.brand || rule.funding || rule.country) rules.push(rule);
  }
  return rules;
}

/** True when any configured rule matches the card's reported brand, funding, and country. */
export function isBlockedTrialCard(
  card: { cardBrand?: string; cardFunding?: string; cardCountry?: string },
  rules: readonly BlockedTrialCardRule[] | undefined,
): boolean {
  if (!rules || rules.length === 0) return false;
  const brand = card.cardBrand?.trim().toLowerCase();
  const funding = card.cardFunding?.trim().toLowerCase();
  const country = card.cardCountry?.trim().toUpperCase();
  return rules.some(
    (rule) =>
      (!rule.brand || rule.brand === brand) &&
      (!rule.funding || rule.funding === funding) &&
      (!rule.country || rule.country === country),
  );
}

// SECONDFIRE: blocked-trial
/** Keeps an ineligible trial on hold locally for manual billing review. */
export async function loadAllowedSubscription(
  provider: BillingProvider,
  customerId: string,
  rules: readonly BlockedTrialCardRule[] | undefined,
): Promise<{ snapshot: BillingSubscriptionSnapshot | null; trialCardBlocked: boolean }> {
  const live = await provider.getCustomerSubscription(customerId);
  // SECONDFIRE: blocked-trial
  if (live && live.status === "trialing" && !live.paidAt && isBlockedTrialCard(live, rules))
    return holdTrialForReview(customerId, live);
  return { snapshot: live, trialCardBlocked: false };
}
