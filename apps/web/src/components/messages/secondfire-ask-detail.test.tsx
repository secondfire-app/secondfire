// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@secondfire/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => (
    <span data-testid="chat-markdown">{children}</span>
  ),
}));
vi.mock("../../lib/query/rpc", () => ({
  rpc: {},
  rpcForSpace: () => ({}),
  createSpaceRpc: () => ({}),
  selectedSpaceId: () => null,
}));
vi.mock("../vault/use-vault-contacts", () => ({ useVaultContacts: () => [] }));

import type { AskBlock } from "./AskCard";
import { AskCard } from "./AskCard";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function renderCard(block: AskBlock) {
  await act(async () =>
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
}

function buttonByText(label: string) {
  return [...container.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === label,
  );
}

it("renders long question details in full inline without collapsing", async () => {
  const lines = Array.from(
    { length: 14 },
    (_, i) => `Riga ${i + 1}: dettaglio completo della voce.`,
  );
  const detail = lines.join("\n");

  for (const detailMarkdown of [undefined, true] as const) {
    await renderCard({
      kind: "ask",
      text: "Quale opzione vuoi scegliere?",
      detail,
      detailFormat: "text",
      detailMarkdown,
      status: "pending",
      actions: [
        { id: "choice-1", label: "Prima" },
        { id: "choice-2", label: "Seconda" },
      ],
    });
    const el = container.querySelector('[data-testid="ask-detail"]')!;
    expect(el.textContent).toContain("Riga 1:");
    expect(el.textContent).toContain("Riga 14:");
    expect(buttonByText("Show all")).toBeUndefined();
  }
});

it("collapses very long question details on a clean line boundary with an explicit Show all button", async () => {
  const lines = Array.from(
    { length: 30 },
    (_, i) => `Line ${i + 1}: detailed entry describing the pending item.`,
  );
  const detail = lines.join("\n");

  await renderCard({
    kind: "ask",
    text: "Confirm these entries?",
    detail,
    detailFormat: "text",
    status: "pending",
    actions: [
      { id: "choice-1", label: "Confirm" },
      { id: "choice-2", label: "Cancel" },
    ],
  });

  const el = container.querySelector('[data-testid="ask-detail"]')!;
  expect(el.textContent).toContain("Line 1:");
  expect(el.textContent).not.toContain("Line 30:");

  const toggle = buttonByText("Show all");
  expect(toggle).toBeDefined();
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");

  await act(async () => toggle!.click());

  expect(container.querySelector('[data-testid="ask-detail"]')!.textContent).toContain("Line 30:");
  const collapse = buttonByText("Show less");
  expect(collapse).toBeDefined();
  expect(collapse?.getAttribute("aria-expanded")).toBe("true");
});

it("uses SecondfireAskDetail with Show all / Show less for settled approvals and collapsible site details", async () => {
  const longBody = Array.from(
    { length: 30 },
    (_, i) => `Payload line ${i + 1}: request field value`,
  ).join("\n");

  // 1. Settled approval card (opened collapsible) must collapse cleanly with Show all / Show less.
  await renderCard({
    kind: "ask",
    approvalEffectId: "eff-settled",
    text: "Send message?",
    detail: longBody,
    detailFormat: "text",
    status: "answered",
    answer: "allow",
    actions: [
      { id: "allow", label: "Allow once" },
      { id: "deny", label: "Deny" },
    ],
  });
  const settledTrigger = container.querySelector('[data-testid="settled-approval"] button')!;
  await act(async () => (settledTrigger as HTMLButtonElement).click());
  expect(container.querySelector('[data-testid="ask-detail"]')!.textContent).not.toContain(
    "Payload line 30:",
  );
  const settledToggle = buttonByText("Show all");
  expect(settledToggle).toBeDefined();
  await act(async () => settledToggle!.click());
  expect(container.querySelector('[data-testid="ask-detail"]')!.textContent).toContain(
    "Payload line 30:",
  );
  expect(buttonByText("Show less")).toBeDefined();

  // 2. Site request collapsible detail must use Show all / Show less without duplicate test ids.
  await renderCard({
    kind: "ask",
    approvalEffectId: "eff-site",
    site: "api.example.test",
    text: "POST to api.example.test?",
    detail: `POST https://api.example.test/items\n${longBody}`,
    status: "pending",
    actions: [
      { id: "allow", label: "Allow once" },
      { id: "deny", label: "Deny" },
    ],
  });
  expect(container.querySelectorAll('[data-testid="ask-detail"]')).toHaveLength(1);
  const detailsTrigger = buttonByText("Details");
  expect(detailsTrigger).toBeDefined();
  await act(async () => detailsTrigger!.click());
  expect(container.querySelectorAll('[data-testid="ask-detail"]')).toHaveLength(1);
  expect(container.querySelector('[data-testid="ask-detail"]')!.textContent).not.toContain(
    "Payload line 30:",
  );
  const siteToggle = buttonByText("Show all");
  expect(siteToggle).toBeDefined();
  await act(async () => siteToggle!.click());
  expect(container.querySelector('[data-testid="ask-detail"]')!.textContent).toContain(
    "Payload line 30:",
  );
  expect(buttonByText("Show less")).toBeDefined();
});

it("shows every line of a mandatory confirmation above its buttons", async () => {
  const card: AskBlock = {
    kind: "ask",
    approvalEffectId: "eff-group",
    text: "Allow these 30 actions?",
    detail: Array.from({ length: 30 }, (_, i) => `Send Email ${i + 1}`).join("\n"),
    detailFormat: "text",
    status: "pending",
    actions: [
      { id: "allow", label: "Allow once" },
      { id: "deny", label: "Deny" },
    ],
  };
  await renderCard(card);
  expect(buttonByText("Show all")).toBeDefined();
  await renderCard({ ...card, secondfireGate: { mandatory: true } });
  expect(container.querySelector('[data-testid="ask-detail"]')!.textContent).toContain(
    "Send Email 30",
  );
  expect(buttonByText("Show all")).toBeUndefined();
});

it("never collapses a computer proposal detail or splits a Markdown fenced code block", async () => {
  const lines = Array.from({ length: 30 }, (_, i) => `step ${i + 1}: click button`);
  await renderCard({
    kind: "ask",
    approvalEffectId: "eff-1",
    computerProposal: true,
    text: "Confirm computer action?",
    detail: lines.join("\n"),
    detailFormat: "text",
    status: "pending",
    actions: [
      { id: "allow", label: "Confirm" },
      { id: "deny", label: "Stop" },
    ],
  });

  expect(container.querySelector('[data-testid="ask-detail"]')!.textContent).toContain(
    "step 30: click button",
  );
  expect(buttonByText("Show all")).toBeUndefined();

  // Markdown with an open fenced code block crossing the preview boundary must not break fences.
  const fenced = [
    "Intro line",
    "```",
    ...Array.from({ length: 26 }, (_, i) => `code line ${i + 1}`),
    "```",
  ].join("\n");
  await renderCard({
    kind: "ask",
    text: "Review this snippet?",
    detail: fenced,
    detailFormat: "text",
    detailMarkdown: true,
    status: "pending",
    actions: [{ id: "choice-1", label: "Looks good" }],
  });
  const toggle = buttonByText("Show all");
  expect(toggle).toBeDefined();
  const preview = container.querySelector('[data-testid="ask-detail"]')!.textContent ?? "";
  expect(preview).toContain("Intro line");
  expect(preview).not.toContain("```");
});

it("never says once on a card whose yes lasts for the chat", async () => {
  const card: AskBlock = {
    kind: "ask",
    approvalEffectId: "effect-1",
    text: "Let this bot read Messages and Mail on your Mac?",
    status: "pending",
    actions: [
      { id: "allow", label: "Allow in this chat", lasts: true },
      { id: "deny", label: "Deny" },
    ],
  };
  await renderCard(card);
  expect(buttonByText("Allow in this chat")).toBeDefined();
  await renderCard({ ...card, status: "answered", answer: "allow" });
  expect(container.textContent).toContain("Approved");
  expect(container.textContent).not.toContain("once");
});
