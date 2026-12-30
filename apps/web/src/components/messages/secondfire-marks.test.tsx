// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { MessageBlock } from "@secondfire/contracts";
import { chatAppAskText } from "@secondfire/core";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as string[]);
vi.mock("@secondfire/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  useLinkFavicon: () => ({ icon: null, unusable: () => undefined }),
}));
vi.mock("../../lib/query/query", () => ({
  useSave: ({ save }: { save: (input: string, rpc: unknown) => unknown }) => ({
    pending: false,
    error: null,
    run: (input: string) => void save(input, {}),
  }),
}));

import { AskCard } from "./AskCard";
import { OutgoingDraftCard } from "./OutgoingDraftCard";

type Ask = Extract<MessageBlock, { kind: "ask" }>;

const RLO = "\u202E";
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeAll(() => {
  i18n.load("en", {});
  i18n.activate("en");
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

const notice = () => container.querySelector('[data-testid="reversing-marks-notice"]');
const button = (name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;
const before = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

const mail = (to: string, detail: string): Ask => ({
  kind: "ask",
  text: `Send email to ${to}?`,
  approvalEffectId: "effect-1",
  emailEnvelope: { to: [to], cc: [] },
  detail,
  detailFormat: "text",
  status: "pending",
  actions: [
    { id: "allow", label: "Allow once" },
    { id: "deny", label: "Deny" },
  ],
});
const card = (block: Ask) =>
  act(async () =>
    root.render(
      <AskCard
        block={block}
        canAnswer
        canDismiss
        onAnswer={async () => undefined}
        onDismiss={async () => undefined}
      />,
    ),
  );

it.each([
  ["recipient", mail(`a${RLO}b@example.com`, "Hello\n\nText")],
  ["subject", mail("a@example.com", `Invoice ${RLO}fdp.exe\n\nText`)],
  ["body", mail("a@example.com", `Invoice\n\nSee ${RLO}txt`)],
])("shows a mark in the %s and warns before the buttons", async (_, block) => {
  const stored = structuredClone(block);
  await card(block);
  expect(container.textContent).toContain("\\u{202e}");
  expect(container.textContent).not.toContain(RLO);
  const allow = button("Allow once");
  expect(before(notice()!, allow)).toBe(true);
  expect(allow.getAttribute("aria-describedby")).toBe(notice()!.id);
  expect(block).toEqual(stored);
});

it("warns on an answered card and leaves Hebrew and Arabic alone", async () => {
  await card({ ...mail(`a${RLO}b@example.com`, "s\n\nt"), status: "answered", answer: "allow" });
  expect(notice()).not.toBeNull();
  await card(mail("a@example.com", "\u05E9\u05DC\u05D5\u05DD\u200F\n\n\u0645\u061C\u200E"));
  expect(notice()).toBeNull();
  expect(container.textContent).not.toContain("\\u{");
});

it.each([
  // A recipient carrying a mark is not a valid address, so that draft cannot be sent at all.
  [`a${RLO}b@example.com`, false],
  ["ab@example.com", true],
])("shows a draft to %s with codes and sends exactly what is stored", async (to, sendable) => {
  const values = {
    kind: "email" as const,
    to,
    subject: `Invoice ${RLO}fdp.exe`,
    body: `See ${RLO}txt`,
  };
  sent.length = 0;
  await act(async () =>
    root.render(
      <OutgoingDraftCard
        block={{
          kind: "ask",
          text: "Mail",
          status: "pending",
          outgoingDraft: {
            source: "Mail",
            values,
            keys: { to: "to", subject: "subject", body: "body" },
          },
        }}
        canAnswer
        onAnswer={async (answer) => sent.push(answer)}
      />,
    ),
  );
  const fields = [...container.querySelectorAll<HTMLInputElement>("input, textarea")];
  expect(fields.map((field) => field.value)).toEqual([
    "Invoice \\u{202e}fdp.exe",
    to.replace(RLO, "\\u{202e}"),
    "See \\u{202e}txt",
  ]);
  const send = button("Send");
  expect(before(notice()!, fields[0]!)).toBe(true);
  expect(send.getAttribute("aria-describedby")).toBe(notice()!.id);
  await act(async () => send.click());
  expect(sent).toEqual(sendable ? [JSON.stringify({ outgoingDraft: values })] : []);
});

it("warns in a chat app without changing the stored question", () => {
  const block: Ask = { kind: "ask", text: `Open ${RLO}fdp.exe?`, status: "pending" };
  const stored = structuredClone(block);
  const message = chatAppAskText(block)!;
  expect(message).toContain("Open \\u{202e}fdp.exe?");
  expect(message).toMatch(/^Warning.*\nAttenzione/);
  expect(message).not.toContain(RLO);
  expect(block).toEqual(stored);
});
