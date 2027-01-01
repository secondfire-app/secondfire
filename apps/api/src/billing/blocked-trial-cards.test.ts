import type { BillingProvider, BillingSubscriptionSnapshot } from "@secondfire/adapter-kit"; // SECONDFIRE: blocked-trial
import { BillingEmulator } from "@secondfire/adapters"; // SECONDFIRE: blocked-trial
import { describe, expect, it } from "vitest";
import {
  isBlockedTrialCard,
  loadAllowedSubscription,
  parseBlockedTrialCards,
} from "./blocked-trial-cards.js"; // SECONDFIRE: blocked-trial

describe("blocked trial cards", () => {
  it("parses empty and single-predicate rules", () => {
    expect(parseBlockedTrialCards(undefined)).toEqual([]);
    expect(parseBlockedTrialCards("  ")).toEqual([]);
    expect(parseBlockedTrialCards("prepaid, AMEX, gb")).toEqual([
      { funding: "prepaid" },
      { brand: "amex" },
      { country: "GB" },
    ]);
  });

  it("parses combined country, brand, and funding rules in any order", () => {
    expect(parseBlockedTrialCards("gb:visa:debit, debit:mastercard:fr")).toEqual([
      { country: "GB", brand: "visa", funding: "debit" },
      { funding: "debit", brand: "mastercard", country: "FR" },
    ]);
  });

  it("matches a card only when every predicate in a rule matches", () => {
    const rules = parseBlockedTrialCards("prepaid, gb:visa:debit");

    expect(
      isBlockedTrialCard({ cardBrand: "visa", cardFunding: "prepaid", cardCountry: "US" }, rules),
    ).toBe(true);
    expect(
      isBlockedTrialCard({ cardBrand: "visa", cardFunding: "debit", cardCountry: "GB" }, rules),
    ).toBe(true);
    expect(
      isBlockedTrialCard({ cardBrand: "visa", cardFunding: "credit", cardCountry: "GB" }, rules),
    ).toBe(false);
    expect(
      isBlockedTrialCard({ cardBrand: "visa", cardFunding: "debit", cardCountry: "US" }, rules),
    ).toBe(false);
    expect(isBlockedTrialCard({}, rules)).toBe(false);
    expect(
      isBlockedTrialCard({ cardBrand: "visa", cardFunding: "prepaid", cardCountry: "US" }, []),
    ).toBe(false);
  });

  // SECONDFIRE: blocked-trial
  it("holds only local trial access and leaves the provider subscriptions and checkout", async () => {
    const emulator = new BillingEmulator();
    const { customerId } = await emulator.createCustomer({
      email: "owner@example.com",
      organizationId: "org-1",
    });
    const checkout = {
      customerId,
      seats: 1,
      successUrl: "https://app.example/ok",
      cancelUrl: "https://app.example/no",
    };
    await emulator.createCheckout(checkout);
    const paidId = emulator.completeCheckout(customerId);
    emulator.checkouts.set(customerId, checkout);
    const paid = emulator.subscriptions.find((item) => item.subscriptionId === paidId)!;
    const { paidAt: _paidAt, ...trialFields } = paid;
    emulator.subscriptions.push({
      ...trialFields,
      created: paid.created + 10,
      subscriptionId: "sub_trial",
      subscriptionItemId: "si_trial",
      status: "trialing",
      cardBrand: "visa",
      cardFunding: "prepaid",
      cardCountry: "US",
      endedAt: null,
    });

    const result = await loadAllowedSubscription(
      emulator,
      customerId,
      parseBlockedTrialCards("prepaid"),
    );

    expect(result.trialCardBlocked).toBe(true);
    expect(result.snapshot).toMatchObject({ subscriptionId: "sub_trial", status: "paused" });
    expect(emulator.subscriptions.map((item) => item.status)).toEqual(["active", "trialing"]);
    expect(emulator.checkouts.has(customerId)).toBe(true);
  });

  // SECONDFIRE: blocked-trial
  it("keeps the subscription reference without asking the provider to cancel", async () => {
    const live: BillingSubscriptionSnapshot = {
      subscriptionId: "sub_trial",
      subscriptionItemId: "si_trial",
      priceId: "price",
      status: "trialing",
      seats: 1,
      trialEndsAt: null,
      currentPeriodStartsAt: null,
      currentPeriodEndsAt: null,
      cancelAtPeriodEnd: false,
      endedAt: null,
      cardFunding: "prepaid",
    };
    const calls: string[] = [];
    const provider = {
      async getCustomerSubscription() {
        return live;
      },
      async cancelCustomerSubscriptions() {
        calls.push("all");
      },
    } as unknown as BillingProvider;

    const result = await loadAllowedSubscription(
      provider,
      "cus_1",
      parseBlockedTrialCards("prepaid"),
    );

    expect(result).toEqual({ snapshot: { ...live, status: "paused" }, trialCardBlocked: true });
    expect(calls).toEqual([]);
  });
});
