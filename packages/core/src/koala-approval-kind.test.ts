import { describe, expect, it } from "vitest";
import { koalaKindRuleFor, koalaRulesAllowWebReads } from "./koala-approval-kind.js";
import { resolveActionApprovalForTools } from "./runs/action-approval.js";

/** Koala fork, caso d991b41d (21/11/2026): «Sempre per questo tipo di azione» as a saved rule. */
describe("the kind of action a rule allows", () => {
  it("every web read, every action of an app, nothing for a built-in tool", () => {
    expect(koalaKindRuleFor("web_fetch", undefined)).toEqual({
      matchKind: "category",
      matchValue: "web_read",
    });
    expect(koalaKindRuleFor("notion-create_page", "notion")).toEqual({
      matchKind: "connector",
      matchValue: "notion",
    });
    expect(koalaKindRuleFor("remember", "remember")).toBeUndefined();
    expect(koalaKindRuleFor("shell", undefined)).toBeUndefined();
  });

  it("a web-read rule allows web_fetch, not a paid request", () => {
    const rules = [{ effect: "always_allow", matchKind: "category", matchValue: "web_read" }];
    expect(koalaRulesAllowWebReads(rules)).toBe(true);
    const fetch = resolveActionApprovalForTools({
      tools: [{ name: "web_fetch" }],
      rules,
    } as never);
    expect(fetch.decision).toBe("allow");
    expect(fetch.source).toBe("always_allow");
    const paid = resolveActionApprovalForTools({
      tools: [{ name: "paid_request" }],
      rules,
    } as never);
    expect(paid.source).not.toBe("always_allow");
  });
});

describe("a card with the third choice", () => {
  it("is still an approval card, so its answer approves the action", async () => {
    const { isApprovalAskBlock } = await import("./runs/action-approval.js");
    expect(
      isApprovalAskBlock({
        kind: "ask",
        approvalEffectId: "effect-1",
        actions: [
          { id: "allow", label: "Allow once" },
          { id: "always", label: "Always allow example.com" },
          { id: "always_kind", label: "Always allow this kind of action" },
          { id: "deny", label: "Deny" },
        ],
      }),
    ).toBe(true);
  });
});
