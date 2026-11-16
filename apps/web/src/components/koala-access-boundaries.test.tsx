// @vitest-environment jsdom
import type { KoalaAccessBoundaries } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaAccessBoundariesEditor } from "./koala-access-boundaries";
import type { KoalaAccessClient } from "./koala-access-data";

vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
let host: HTMLDivElement;
let root: Root;
const initial: KoalaAccessBoundaries = {
  mode: "respond",
  email: false,
  files: false,
  computer: false,
  instructions: false,
  memory: false,
  activity: true,
};
const save = vi.fn(async () => ({ id: "saved" }));
const applied = vi.fn();
const close = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  save.mockClear();
  applied.mockClear();
  close.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function render(uses?: number) {
  await act(async () =>
    root.render(
      <KoalaAccessBoundariesEditor
        initial={initial}
        preset={
          uses === undefined
            ? undefined
            : { id: "original", name: "Consultation", uses, boundaries: initial }
        }
        agentName="Legal"
        recipientName="Jack"
        api={{ boundarySave: save } as unknown as KoalaAccessClient}
        onApply={applied}
        onClose={close}
        onChanged={async () => {}}
      />,
    ),
  );
}
async function click(label: string) {
  const element = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === label,
  );
  if (!element) throw new Error(`Missing button ${label}`);
  await act(async () => element.click());
}
async function choose(label: string) {
  const element = [...document.querySelectorAll("label")].find((node) =>
    node.textContent?.includes(label),
  );
  if (!element) throw new Error(`Missing choice ${label}`);
  await act(async () => element.click());
}
const checked = (label: string) =>
  [...document.querySelectorAll("label")]
    .find((node) => node.textContent?.includes(label))
    ?.querySelector("input")?.checked;

describe("Koala boundary screens 13, 14, 27, 31", () => {
  it("saves unnamed boundaries only for this recipient and shows USARE as coming soon", async () => {
    await render();
    expect(document.body.textContent).toContain("Coming soon");
    await choose("Instructions");
    await click("Apply");
    expect(save).not.toHaveBeenCalled();
    expect(applied).toHaveBeenCalledWith({ ownBoundaries: { ...initial, instructions: true } });
  });
  it("checking computer also enables email and files; removing either turns computer off", async () => {
    await render();
    await choose("Also act");
    await choose("Use the computer");
    expect(checked("Send email")).toBe(true);
    expect(checked("Modify files")).toBe(true);
    await choose("Send email");
    expect(checked("Use the computer")).toBe(false);
    await click("Apply");
    expect(applied).toHaveBeenCalledWith({
      ownBoundaries: { ...initial, mode: "act", files: true },
    });
  });
  it("shared edits require an explicit change-everywhere decision", async () => {
    await render(3);
    await choose("Memory");
    await click("Apply");
    expect(save).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("3");
    await click("Change everywhere");
    expect(save).toHaveBeenCalledWith({
      id: "original",
      name: "Consultation",
      boundaries: { ...initial, memory: true },
      change: "everywhere",
    });
    expect(applied).toHaveBeenCalledWith({ boundaryId: "saved" });
  });
  it("saving another name never updates the shared original", async () => {
    await render(4);
    await choose("Instructions");
    await click("Apply");
    await click("Save with another name");
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Boundary name"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "Drafts",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Apply");
    expect(save).toHaveBeenCalledWith({
      id: "original",
      name: "Drafts",
      boundaries: { ...initial, instructions: true },
      change: "copy",
    });
  });
  it("canceling the global change preserves the editor and writes nothing", async () => {
    await render(2);
    await choose("Memory");
    await click("Apply");
    await click("Cancel");
    expect(save).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(checked("Memory")).toBe(true);
  });
});
