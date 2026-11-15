import { MessageBlock } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { buildApprovalAskBlock } from "./approval-ask.js";

function card(tool: string, args: Record<string, unknown>, secrets: string[] = []) {
  return buildApprovalAskBlock("effect", tool, args, secrets);
}
function summary(tool: string, args: Record<string, unknown>, secrets: string[] = []) {
  return Reflect.get(card(tool, args, secrets), "approvalSummary");
}
describe("Koala human approval summaries", () => {
  it.each(["send_email", "gmail_send_email", "GMAIL_SEND_EMAIL", "mcp__outlook__send_mail"])(
    "describes email %s with all recipients",
    (tool) => {
      expect(
        summary(tool, {
          to: ["alice@example.test", "bob@example.test"],
          cc: "carlo@example.test",
          bcc: ["dora@example.test"],
          subject: "Incontro",
          body: "Ci vediamo domani.",
        }),
      ).toEqual({
        kind: "email",
        target: "alice@example.test, bob@example.test, carlo@example.test, dora@example.test",
        subject: "Incontro",
        preview: "Ci vediamo domani.",
      });
    },
  );
  it("supports connector recipient objects and message bodies", () => {
    expect(
      summary("mcp__outlook__sendMail", {
        message: {
          toRecipients: [{ emailAddress: { address: "alice@example.test" } }],
          subject: "Incontro",
          body: { content: "Domani" },
        },
      }),
    ).toMatchObject({
      kind: "email",
      target: "alice@example.test",
      subject: "Incontro",
      preview: "Domani",
    });
  });
  it("bounds the preview without changing the raw detail", () => {
    const args = { to: "alice@example.test", body: "a".repeat(5000) };
    const block = card("send_email", args);
    const value = summary("send_email", args);
    expect(value.preview).toBe(`${"a".repeat(240)}…`);
    expect(block).toHaveProperty(
      "detail",
      `${`to: alice@example.test\nbody: ${args.body}`.slice(0, 4000)}…`,
    );
  });
  it("redacts before truncating and preserves already redacted values", () => {
    const value = summary(
      "send_email",
      { to: "[redacted]", subject: "fake-secret", body: `${"x".repeat(235)}fake-secret` },
      ["fake-secret"],
    );
    expect(value.target).toBe("[redacted]");
    expect(value.subject).toBe("[redacted]");
    expect(JSON.stringify(value)).not.toContain("fake-");
  });
  it.each(["delete_email", "gmail_delete_email", "mcp__drive__remove_file"])(
    "identifies deletion %s",
    (tool) => {
      expect(summary(tool, { ids: ["mail-1", "mail-2"] })).toEqual({
        kind: "delete",
        target: "mail-1, mail-2",
      });
    },
  );
  it.each(["web_fetch", "service_call", "paid_request"])(
    "names the destination for %s without URL credentials",
    (tool) => {
      expect(
        summary(
          tool,
          {
            url: "https://user:fake-secret@api.example.test/path?token=fake-secret",
            method: "POST",
          },
          ["fake-secret"],
        ),
      ).toEqual({ kind: "request", target: "api.example.test" });
    },
  );
  it.each([undefined, "GET", "get"])("does not summarize a read-only web_fetch %s", (method) => {
    expect(summary("web_fetch", { url: "https://example.test", method })).toBeUndefined();
  });
  it("shows MCP server, tool and three shortest non-secret arguments", () => {
    expect(
      summary("mcp__documents__update_page", {
        body: "long".repeat(100),
        title: "Memo",
        id: "p1",
        published: true,
        access_token: "hidden",
        masked: "[redacted]",
      }),
    ).toEqual({
      kind: "tool",
      target: "update_page",
      server: "documents",
      arguments: ["id: p1", "title: Memo", "published: true"],
    });
  });
  it("describes a connector write", () => {
    expect(summary("slack_send_message", { channel: "general", text: "Ciao" })).toEqual({
      kind: "tool",
      target: "send_message",
      server: "slack",
      arguments: ["text: Ciao", "channel: general"],
    });
  });
  it.each(["unknown_tool", "mcp__docs__list_pages", "update_bot", "purchase"])(
    "leaves %s unchanged",
    (tool) => {
      expect(summary(tool, { name: "Example" })).toBeUndefined();
    },
  );
  it("does not change specialized instruction or purchase cards", () => {
    expect(
      card("update_bot", { previousInstructions: "old", instructions: "new" }),
    ).not.toHaveProperty("approvalSummary");
    expect(
      buildApprovalAskBlock("e", "paid_request", {}, [], {
        summary: { title: "Purchase", lines: [] },
      }),
    ).not.toHaveProperty("approvalSummary");
  });
  it("preserves the summary through message validation", () => {
    expect(MessageBlock.parse(card("send_email", { to: "alice@example.test" }))).toHaveProperty(
      "approvalSummary.kind",
      "email",
    );
  });
});

it("names the actual service id when service_call has no site", () => {
  expect(
    summary("service_call", {
      service: "people.email",
      query: { full_name: "Anna Esempio" },
      max_cost_usd: 0.05,
    }),
  ).toEqual({ kind: "service", target: "people.email" });
});
it("prefers the real service id over an unused URL argument", () => {
  expect(
    summary("service_call", {
      service: "maps.places",
      url: "https://not-the-destination.test",
      body: { q: "caffè" },
    }),
  ).toEqual({ kind: "service", target: "maps.places" });
});
it.each(["update_page", "delete_item"])(
  "keeps connector %s unchanged when its server is unknown",
  (tool) => {
    expect(summary(tool, { id: "fixture-id" })).toBeUndefined();
  },
);
