import { MessageBlock } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { buildApprovalAskBlock } from "./approvals/approval-ask.js";

const email = {
  to: ["alice@example.test", "bob@example.test"],
  cc: ["carlo@example.test", "dora@example.test"],
  subject: "Incontro",
  text: "Ci vediamo domani.",
};
function card(tool: string, args: Record<string, unknown>, secrets: string[] = []) {
  const block = buildApprovalAskBlock("effect", tool, args, secrets);
  if (block.kind !== "ask") throw new Error("Expected approval card");
  return block;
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
    expect(summary("send_email", args)).toMatchObject({
      preview: "a".repeat(240),
      omittedCharacters: 4760,
    });
    expect(card("send_email", args)).toHaveProperty(
      "detail",
      `${`to: ${args.to}\nsubject: ${args.subject}\ntext: ${args.text}`.slice(0, 4000)}…`,
    );
  });
  it("never truncates recipients, including long valid addresses", () => {
    const to = Array.from({ length: 10 }, (_, i) => `${"a".repeat(55)}${i}@example.test`);
    expect(summary("send_email", { ...email, to, cc: [] })).toHaveProperty("target", to.join(", "));
  });
  it("redacts before truncating and preserves masked values", () => {
    const value = summary(
      "send_email",
      { ...email, subject: "[redacted]", text: `${"x".repeat(235)}fake-secret` },
      ["fake-secret", "alice@example.test"],
    );
    expect(value).toMatchObject({ target: "[redacted], bob@example.test", subject: "[redacted]" });
    expect(JSON.stringify(value)).not.toContain("fake-");
    expect(summary("send_email", { ...email, text: "[redacted]" })).toHaveProperty(
      "preview",
      "[redacted]",
    );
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
  });
  it("replaces newlines, controls, direction and zero-width characters with spaces", () => {
    const injected = "a\n\r\t\u0000\u202e\u2066\u2069\u200b\u034f\ufe0f\u2028b";
    const clean = "a b";
    expect(summary("send_email", { ...email, subject: injected, text: injected })).toMatchObject({
      subject: clean,
      preview: clean,
    });
    expect(summary("delete_email", { ids: [injected] })).toMatchObject({ target: clean });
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
  it.each(["mcp__gmail__send_email", "mcp__drive__delete_file", "mcp__a__b__c"])(
    "keeps the original card for %s without inferring a server",
    (tool) => {
      const block = card(tool, email);
      expect(block).not.toHaveProperty("approvalSummary");
      expect(block.text).toContain(tool);
      expect(block.detail).toContain("alice@example.test");
    },
  );
  it.each([
    { version: 2, kind: "tool", target: "b__c", server: "a" },
    { kind: "tool", target: "b__c", server: "a", arguments: [] },
  ])("still parses saved tool summaries without losing the original card", (approvalSummary) => {
    const block = { ...card("mcp__a__b__c", email), approvalSummary };
    const parsed = MessageBlock.parse(block);
    expect(parsed).toHaveProperty("text", block.text);
    expect(parsed).toHaveProperty("detail", block.detail);
  });
  it.each([
    [`${"a".repeat(239)}🙂界`, `${"a".repeat(239)}🙂`, 1],
    ["🙂".repeat(250), "🙂".repeat(240), 10],
  ])(
    "counts and cuts code points without splitting a character",
    (text, preview, omittedCharacters) => {
      const block = card("send_email", { ...email, text });
      const value = summary("send_email", { ...email, text });
      expect(value).toMatchObject({ preview, omittedCharacters });
      expect(MessageBlock.parse(block)).toHaveProperty(
        "approvalSummary.omittedCharacters",
        omittedCharacters,
      );
    },
  );
  it("does not mark an author's ellipsis or an exactly 240-character body as truncated", () => {
    expect(summary("send_email", { ...email, text: "Fine…" })).toMatchObject({ preview: "Fine…" });
    expect(summary("send_email", { ...email, text: "🙂".repeat(240) })).not.toHaveProperty(
      "omittedCharacters",
    );
  });
  it("collapses whitespace after cleaning in each displayed field and leaves raw detail intact", () => {
    const text = `Prima${" ".repeat(500)}Oggetto: finto`;
    const args = { ...email, subject: "Un  oggetto\u00a0\u2003solo", text };
    expect(summary("send_email", args)).toMatchObject({
      subject: "Un oggetto solo",
      preview: "Prima Oggetto: finto",
    });
    expect(summary("send_email", args)).not.toHaveProperty("omittedCharacters");
    expect(card("send_email", args).detail).toContain(text);
    expect(summary("delete_email", { ids: ["mail  1", "mail\t\u202e 2"] })).toMatchObject({
      target: "mail 1, mail 2",
    });
    expect(
      summary("send_email", { ...email, subject: "fake  secret" }, ["fake  secret"]),
    ).toMatchObject({ subject: "[redacted]" });
  });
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

// Koala fork, collaudo 21/11/2026 (point 6): the card that asks the person to allow call_johnny
// was titled «Review before call_johnny»; it now says what the agent sends to Johnny.
describe("the approval summary of a call to Johnny", () => {
  it("names the problem, the evidence and the links the agent sends", () => {
    const block = card("call_johnny", {
      problem: "La chat non risponde",
      evidence: "Errore alle 10:02",
      links: ["https://example.test/a"],
    });
    expect(Reflect.get(block, "approvalSummary")).toEqual({
      version: 2,
      kind: "johnny",
      problem: "La chat non risponde",
      evidence: "Errore alle 10:02",
      links: "https://example.test/a",
    });
    expect(MessageBlock.parse(block)).toMatchObject({ approvalSummary: { kind: "johnny" } });
  });

  it("masks secrets and leaves an invalid call to the original card", () => {
    expect(
      summary("call_johnny", { problem: "chiave sk-segreta-1 rifiutata" }, ["sk-segreta-1"]),
    ).toMatchObject({ kind: "johnny", problem: expect.not.stringContaining("sk-segreta-1") });
    expect(summary("call_johnny", { problem: "" })).toBeUndefined();
    expect(summary("call_johnny", { problem: "x", extra: true })).toBeUndefined();
  });
});
