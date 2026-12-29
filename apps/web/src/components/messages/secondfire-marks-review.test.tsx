// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { MessageBlock } from "@secondfire/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("@secondfire/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  useLinkFavicon: () => ({ icon: null, unusable: () => undefined }),
}));

import { AskCard } from "./AskCard";
import { SecretAskCard } from "./SecretAskCard";
import { SecondfireAskDetail } from "./secondfire-ask-detail";
import { ReversingMarksNotice } from "./secondfire-marks-notice";

type Ask = Extract<MessageBlock, { kind: "ask" }>;

const RLO = "\u202E";
const LITERAL = "\\u{202e}";
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
const answers: unknown[] = [];

beforeAll(() => {
  i18n.load("en", {});
  i18n.activate("en");
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.append(container); // A form only submits while connected.
  root = createRoot(container);
  answers.length = 0;
});
afterEach(() => act(() => root.unmount()));

const render = (node: ReactNode) => act(async () => root.render(node));
const notice = () => container.querySelector('[data-testid="reversing-marks-notice"]');
const button = (name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;
const before = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
const described = (control: Element) =>
  Boolean(notice()!.id) &&
  (control.getAttribute("aria-describedby") ?? "").split(" ").includes(notice()!.id);
const props = {
  canAnswer: true,
  canDismiss: true,
  onAnswer: async (answer: unknown) => void answers.push(answer),
  onDismiss: async () => undefined,
};

function input(field: HTMLTextAreaElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  return act(async () => {
    set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("shows codes in editable instructions before Apply and sends the chosen characters", async () => {
  const after = `Be kind ${RLO}txt. Write ${LITERAL} as text.`;
  const block: Ask = {
    kind: "ask",
    text: "Update instructions?",
    status: "pending",
    approvalEffectId: "effect-1",
    instructionUpdate: { botId: "bot-1", before: "Be", after, reason: "r" },
    actions: [
      { id: "allow", label: "Allow once" },
      { id: "deny", label: "Deny" },
    ],
  };
  await render(<AskCard block={block} {...props} />);
  await act(async () => button("Edit").click());
  const field = container.querySelector("textarea")!;
  expect(field.value).toBe(`Be kind ${LITERAL}txt. Write ${LITERAL} as text.`);
  expect(before(notice()!, button("Apply"))).toBe(true);
  expect(described(button("Apply"))).toBe(true);
  await input(field, `${field.value}!`);
  await act(async () => button("Apply").click());
  expect(answers).toEqual([JSON.stringify({ instructions: `${after}!` })]);
});

it("does not warn on a card where a code is only written", async () => {
  await render(<AskCard block={{ kind: "ask", text: `Type ${LITERAL}?` }} {...props} />);
  expect(notice()).toBeNull();
});

it("warns on a card asking for a password", async () => {
  await render(
    <SecretAskCard
      block={{
        kind: "ask",
        text: `Password for ${RLO}knab`,
        status: "pending",
        input: "secret",
        purpose: "password",
      }}
      {...props}
    />,
  );
  expect(container.textContent).not.toContain(RLO);
  const field = container.querySelector("input")!;
  expect(before(notice()!, field)).toBe(true);
  expect(described(field)).toBe(true);
});

it("describes every control with the warning, including ones that appear later", async () => {
  const card = (more: boolean) => (
    <div>
      <ReversingMarksNotice show />
      <button type="button">More</button>
      {more ? <button type="button">Later</button> : null}
    </div>
  );
  await render(card(false));
  await render(card(true));
  expect(described(button("More"))).toBe(true);
  expect(described(button("Later"))).toBe(true);
});

it("never shows half a code in a collapsed detail", async () => {
  const detail = `${"a".repeat(1198)}${LITERAL}${"b".repeat(900)}`;
  await render(
    <SecondfireAskDetail detail={detail} detailDirection="auto" markdown={false} compact={false} />,
  );
  expect(container.textContent).toContain(`${"a".repeat(1198)}…`);
});
