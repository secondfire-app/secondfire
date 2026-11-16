// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClearConversationDialog } from "./dialogs";

vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
  Plural: () => null,
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const press = (label: string) =>
  act(async () =>
    [...document.querySelectorAll("button")].find((item) => item.textContent === label)!.click(),
  );

// «Clear conversation» in the agent panel's menu only opens this question (refinement 4, point 6).
it("clears the conversation only after the question is answered with «Clear»", async () => {
  const onConfirm = vi.fn(async () => {});
  const onCancel = vi.fn();
  await act(async () =>
    root.render(
      <ClearConversationDialog
        bot={{ name: "Legale" }}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    ),
  );
  expect(document.body.textContent).toContain("Clear Legale’s conversation?");
  expect(document.body.textContent).toContain("permanently removes every message");
  expect(onConfirm).not.toHaveBeenCalled();

  await press("Cancel");
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();

  await press("Clear");
  expect(onConfirm).toHaveBeenCalledTimes(1);
});
