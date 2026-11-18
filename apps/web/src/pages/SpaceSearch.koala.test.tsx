// @vitest-environment jsdom

import type { Bot, SearchHit } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { SpaceSearchResults } from "./SpaceSearch";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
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

const scout = {
  id: "bot-1",
  name: "Scout",
  color: "#2A92FE",
  koalaAppearance: { ears: "classiche", nose: "largo", fur: "chiaro" },
} as unknown as Bot;

const message: SearchHit = {
  kind: "message",
  botId: "bot-1",
  botName: "Scout",
  title: "Price list",
  snippet: "the October discounts",
  messageId: "message-1",
  seq: 4,
};

// Comparison, point 7: a result shows its agent's koala at 36 on the left, and says what it is
// («Messaggio») in the catalog's words, the style taking care of the rest.
it("shows a result's agent as its koala and marks what the result is", async () => {
  await act(async () =>
    root.render(
      <SpaceSearchResults
        hits={[message, { ...message, kind: "conversation", groupId: "group-1", botId: undefined }]}
        bots={[scout]}
        loading={false}
        error={null}
        onRetry={() => {}}
        onSelect={() => {}}
      />,
    ),
  );
  const [fromScout, fromGroup] = [...container.querySelectorAll("[data-koala-search-hit]")];
  expect(fromScout?.querySelector("svg.koala-face")?.getAttribute("width")).toBe("36");
  expect(fromScout?.querySelector("[data-koala-search-kind]")?.textContent).toBe("Message");
  expect(fromGroup?.querySelector("svg.koala-face")).toBeNull();
});
