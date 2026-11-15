import { MessageBlock } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { buildApprovalAskBlock } from "./approval-ask.js";

const email = {
  to: ["alice@example.test", "bob@example.test"],
  cc: ["carlo@example.test", "dora@example.test"],
  subject: "Incontro",
  text: "Ci vediamo domani.",
};
function card(tool: string, args: Record<string, unknown>, secrets: string[] = []) {
  return buildApprovalAskBlock("effect", tool, args, secrets);
}
function summary(tool: string, args: Record<string, unknown>, secrets: string[] = []) {
  return Reflect.get(card(tool, args, secrets), "approvalSummary");
}
describe("Koala conservative approval summaries", () => {
  it("summarizes only the known internal email schema, retaining every To and Cc recipient", () => {
    expect(summary("send_email", email)).toEqual({
      version: 2,
      kind: "email",
      target: email.to.join(", "),
      cc: email.cc.join(", "),
      subject: email.subject,
      preview: email.text,
    });
  });
  it("normalizes addresses as the internal sender does and accepts a single recipient", () => {
    expect(
      summary("send_email", { to: "Alice@EXAMPLE.test", subject: "  Riunione  ", text: " Ciao " }),
    ).toMatchObject({ target: "Alice@example.test", subject: "Riunione", preview: "Ciao" });
  });
  it.each(["bcc", "attachments", "inReplyTo", "unexpected"])(
    "omits emails with unshown %s",
    (key) => {
      expect(summary("send_email", { ...email, [key]: "extra" })).toBeUndefined();
    },
  );
  it.each(["to", "subject", "text"])("requires explicit %s", (key) => {
    const args: Record<string, unknown> = { ...email };
    delete args[key];
    expect(summary("send_email", args)).toBeUndefined();
  });
  it.each([
    { ...email, to: [] },
    { ...email, to: "invalid" },
    { ...email, subject: "" },
    { ...email, text: "" },
    { ...email, to: Array(11).fill("a@example.test"), cc: [] },
  ])("omits invalid email %j", (args) => {
    expect(summary("send_email", args)).toBeUndefined();
  });
  it("bounds only the body preview and leaves the raw detail unchanged", () => {
    const args = { to: "alice@example.test", subject: "Incontro", text: "a".repeat(5000) };
    expect(summary("send_email", args).preview).toBe(`${"a".repeat(240)}…`);
    expect(card("send_email", args)).toHaveProperty(
      "detail",
      `${`to: ${args.to}\nsubject: ${args.subject}\ntext: ${args.text}`.slice(0, 4000)}…`,
    );
  });
  it("never truncates recipients, including long valid addresses", () => {
    const to = Array.from({ length: 10 }, (_, i) => `${"a".repeat(55)}${i}@example.test`);
    expect(summary("send_email", { ...email, to, cc: [] }).target).toBe(to.join(", "));
  });
  it("redacts before truncating and preserves masked values", () => {
    const value = summary(
      "send_email",
      { ...email, subject: "[redacted]", text: `${"x".repeat(235)}fake-secret` },
      ["fake-secret", "alice@example.test"],
    );
    expect(value.target).toBe("[redacted], bob@example.test");
    expect(value.subject).toBe("[redacted]");
    expect(JSON.stringify(value)).not.toContain("fake-");
    expect(summary("send_email", { ...email, text: "[redacted]" }).preview).toBe("[redacted]");
  });
  it("redacts before address normalization or trimming can change a secret", () => {
    const value = summary(
      "send_email",
      {
        to: "Alice@EXAMPLE.test",
        cc: "Bob@EXAMPLE.test",
        subject: " fake-subject ",
        text: " fake-body ",
      },
      ["Alice@EXAMPLE.test", "Bob@EXAMPLE.test", " fake-subject ", " fake-body "],
    );
    expect(value).toMatchObject({
      target: "[redacted]",
      cc: "[redacted]",
      subject: "[redacted]",
      preview: "[redacted]",
    });
    expect(summary("delete_email", { ids: [" fake-id "] }, [" fake-id "])).toMatchObject({
      target: "[redacted]",
    });
    expect(summary("mcp__fake-server__fake-tool", {}, ["fake-server", "fake-tool"])).toMatchObject({
      server: "[redacted]",
      target: "[redacted]",
    });
  });
  it("replaces newlines, controls, direction and zero-width characters with spaces", () => {
    const injected = "a\n\r\t\u0000\u202e\u2066\u2069\u200b\u034f\ufe0f\u2028b";
    const clean = `a${" ".repeat(11)}b`;
    expect(summary("send_email", { ...email, subject: injected, text: injected })).toMatchObject({
      subject: clean,
      preview: clean,
    });
    expect(summary("delete_email", { ids: [injected] })).toMatchObject({ target: clean });
    expect(summary(`mcp__${injected}__${injected}`, {})).toMatchObject({
      server: clean,
      target: clean,
    });
  });
  it("describes every internal deletion id", () => {
    expect(summary("delete_email", { ids: ["mail-1", "mail-2"] })).toEqual({
      version: 2,
      kind: "delete",
      target: "mail-1, mail-2",
    });
  });
  it.each([{ ids: [] }, { ids: ["mail-1"], unexpected: true }, { id: "mail-1" }])(
    "omits invalid or extended deletions %j",
    (args) => {
      expect(summary("delete_email", args)).toBeUndefined();
    },
  );
  it.each(["send_email", "sendMail", "delete_email", "remove_label", "update_page", "list_pages"])(
    "uses only the explicit MCP identity for %s",
    (tool) => {
      expect(summary(`mcp__gmail__${tool}`, { ...email, id: "x", access_token: "secret" })).toEqual(
        { version: 2, kind: "tool", target: tool, server: "gmail" },
      );
    },
  );
  it.each([
    "gmail_send_email",
    "GMAIL_SEND_EMAIL",
    "slack_send_message",
    "gmail_delete_email",
    "delete_item",
    "unknown_tool",
    "mcp____send_email",
    "mcp__gmail__",
    "web_fetch",
    "service_call",
    "paid_request",
  ])("leaves %s unchanged", (tool) => {
    expect(
      summary(tool, { ...email, service: "mail", url: "https://example.test", method: "POST" }),
    ).toBeUndefined();
  });
  it("keeps the specialized instruction and purchase cards", () => {
    expect(
      card("update_bot", { previousInstructions: "old", instructions: "new" }),
    ).not.toHaveProperty("approvalSummary");
    expect(
      buildApprovalAskBlock("e", "paid_request", {}, [], {
        summary: { title: "Purchase", lines: [] },
      }),
    ).not.toHaveProperty("approvalSummary");
  });
  it("preserves the version and all fields through message validation", () => {
    expect(MessageBlock.parse(card("send_email", email))).toHaveProperty(
      "approvalSummary",
      summary("send_email", email),
    );
  });
  it("still parses persisted legacy cards", () => {
    const block = {
      ...card("unknown_tool", {}),
      approvalSummary: { kind: "email", target: "old inferred address" },
    };
    expect(() => MessageBlock.parse(block)).not.toThrow();
  });
});
