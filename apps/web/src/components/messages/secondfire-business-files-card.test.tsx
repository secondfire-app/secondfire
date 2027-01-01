// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as string[]);
vi.mock("../../lib/query/query", () => ({
  useSave: () => ({
    pending: false,
    error: null,
    input: undefined,
    run: (input: string) => {
      sent.push(input);
    },
  }),
}));

import { OutgoingDraftCard } from "./OutgoingDraftCard";

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeAll(() => {
  i18n.load("en", {});
  i18n.activate("en");
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.append(container);
  root = createRoot(container);
  sent.length = 0;
});
afterEach(() => act(() => root.unmount()));

const files = [
  { id: "art-1", name: "chart.png", type: "image/png", size: 4 },
  { id: "art-2", name: "notes.txt", type: "text/plain", size: 2 },
];

it("shows the recipient and each file, and the yes keeps that list", async () => {
  await act(async () =>
    root.render(
      <OutgoingDraftCard
        block={{
          kind: "ask",
          text: "Telegram",
          status: "pending",
          actions: [
            { id: "allow", label: "Send" },
            { id: "deny", label: "Discard" },
          ],
          outgoingDraft: {
            source: "Telegram",
            keys: { to: "to", body: "message" },
            values: { kind: "message", to: "Bob(222)", body: "Hi", files },
          },
        }}
        canAnswer
        onAnswer={async (answer) => void sent.push(answer)}
      />,
    ),
  );

  expect(container.textContent).toContain("Bob(222)");
  expect(container.textContent).toContain("chart.png · image/png · 4");
  expect(container.textContent).toContain("notes.txt · text/plain · 2");
  const editable = [...container.querySelectorAll("input, textarea")].map(
    (field) => (field as HTMLInputElement).value,
  );
  expect(editable.some((value) => value.includes("chart.png"))).toBe(false);

  const send = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Send",
  );
  await act(async () => send!.click());
  expect(JSON.parse(sent.at(-1)!).outgoingDraft.files).toEqual(files);
});
