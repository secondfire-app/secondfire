import { describe, expect, it, vi } from "vitest";
import { buildApprovalAskBlock } from "./approvals/approval-ask.js";
import { koalaCardChoices } from "./koala-approval-card.js";

/**
 * Koala fork, caso dell'owner d991b41d (21/11/2026): every confirmation card has «Solo questa
 * volta», «Sempre per <il bersaglio>» and «Sempre per questo tipo di azione»; a dangerous action
 * keeps only «Solo questa volta», with the reason. Invented data.
 */
function turn(outside = false) {
  return {
    deps: { prisma: { attempt: { count: async () => 1 } } },
    run: { trigger: "user" },
    runId: "run-1",
    source: { ownerStartedRun: true },
    state: { koalaOutsideThisTurn: outside },
    trust: { receivedOutsideMessage: vi.fn(async () => false) },
  } as never;
}
const plain = {
  asksEveryTime: false,
  paying: false,
  practiceEmail: false,
  scheduled: false,
  outsideByName: false,
};
const ids = (block: { actions?: Array<{ id: string }> }) => block.actions?.map((a) => a.id);

describe("three choices on a confirmation card", () => {
  it("a web read: this time, always for the site, always for every web read", async () => {
    const choices = await koalaCardChoices(turn(), {
      ...plain,
      name: "web_fetch",
      connectorKind: undefined,
    });
    expect(choices).toEqual({
      onceOnly: false,
      koalaKindRule: { matchKind: "category", matchValue: "web_read" },
    });
    const block = buildApprovalAskBlock(
      "effect-1",
      "web_fetch",
      { url: "https://sintra.ai/prezzi" },
      [],
      choices,
    ) as { actions: Array<{ id: string; label: string }>; koalaKindRule?: unknown };
    expect(ids(block)).toEqual(["allow", "always", "always_kind", "deny"]);
    expect(block.actions[1]?.label).toBe("Always allow sintra.ai");
    expect(block.koalaKindRule).toEqual({ matchKind: "category", matchValue: "web_read" });
  });

  it("a connector action: always for that action, always for every action of the app", async () => {
    const choices = await koalaCardChoices(turn(), {
      ...plain,
      name: "notion-create_page",
      connectorKind: "notion",
    });
    expect(choices.koalaKindRule).toEqual({ matchKind: "connector", matchValue: "notion" });
  });

  it.each([
    ["a payment", { paying: true }, "pay_invoice", "payment"],
    ["a deletion", {}, "gmail-delete_message", "irreversible"],
    ["an e-mail", {}, "send_email", "email"],
    ["a routine that would repeat", { scheduled: true }, "schedule_create", "scheduled"],
  ])("%s keeps only «Solo questa volta», with the reason", async (_what, extra, name, reason) => {
    const choices = await koalaCardChoices(turn(), {
      ...plain,
      ...extra,
      name,
      connectorKind: undefined,
    });
    expect(choices).toEqual({ onceOnly: true, koalaOnceReason: reason });
    const block = buildApprovalAskBlock("effect-1", name, {}, [], choices) as {
      actions?: Array<{ id: string }>;
      koalaOnceReason?: string;
    };
    expect(ids(block)).toEqual(["allow", "deny"]);
    expect(block.koalaOnceReason).toBe(reason);
  });

  it("after outside content of this turn, only a plain web read keeps its choices", async () => {
    await expect(
      koalaCardChoices(turn(true), {
        ...plain,
        name: "notion-create_page",
        connectorKind: "notion",
      }),
    ).resolves.toEqual({ onceOnly: true, koalaOnceReason: "outside" });
    await expect(
      koalaCardChoices(turn(true), { ...plain, name: "web_fetch", connectorKind: undefined }),
    ).resolves.toMatchObject({ onceOnly: false });
  });
});
