// @vitest-environment jsdom

import type { BotAvatarSet, KoalaAppearance } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { KoalaAppearanceEditor as AvatarStudioPopover } from "./koala-appearance-editor";

let container: HTMLDivElement;
let root: Root;
const changed =
  vi.fn<(value: string, avatarSet?: BotAvatarSet, appearance?: KoalaAppearance) => void>();

function Harness({
  value: initial,
  avatarSet: initialSet,
}: {
  value: string;
  avatarSet?: BotAvatarSet;
}) {
  const [value, setValue] = useState(initial);
  const [appearance, setAppearance] = useState<KoalaAppearance>({ ears: "punta", nose: "rombo" });
  const [avatarSet, setAvatarSet] = useState(initialSet);
  return (
    <AvatarStudioPopover
      value={value}
      name="Legale"
      koalaAppearance={appearance}
      identity="sample-bot"
      avatarSet={avatarSet}
      onChange={(next, nextSet, nextAppearance) => {
        changed(next, nextSet, nextAppearance);
        if (nextAppearance) setAppearance(nextAppearance);
        setValue(next);
        if (nextSet !== undefined) setAvatarSet(nextSet);
      }}
    />
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as typeof window.matchMedia;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  changed.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
function button(name: string) {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (node) => node.getAttribute("aria-label") === name || node.textContent === name,
  );
  if (!found) throw new Error(`Missing button ${name}`);
  return found;
}
async function click(name: string) {
  await act(async () => button(name).click());
}
async function render(value: string, avatarSet?: BotAvatarSet, key = "initial") {
  await act(async () => root.render(<Harness key={key} value={value} avatarSet={avatarSet} />));
}

describe("Koala appearance editor", () => {
  it("previews all choices, saves the pair and color together, and restores them on reopen", async () => {
    await render("#2A92FE", "organic");
    await click("Customize bot avatar");
    expect(document.querySelector('[data-testid="avatar-studio"]')?.textContent).toContain(
      "Appearance",
    );
    expect(document.querySelector(".rakazo-organic-avatar")).toBeNull();
    await click("Large ears");
    await click("Shield");
    await click("Gray");
    expect(changed).not.toHaveBeenCalled();
    const previews = document.querySelectorAll(
      '[data-testid="avatar-studio"] svg[data-nose="scudo"]',
    );
    expect(previews.length).toBeGreaterThan(5);
    expect(previews[0]?.outerHTML).toContain('fill="#64748B"');
    await click("Save");
    expect(changed).toHaveBeenLastCalledWith("#94A3B8", "rakazo", {
      ears: "grandi",
      nose: "scudo",
    });
    await click("Customize bot avatar");
    expect(button("Large ears").getAttribute("aria-pressed")).toBe("true");
    expect(button("Shield").getAttribute("aria-pressed")).toBe("true");
  });
  it("discards draft changes on Cancel", async () => {
    await render("#2A92FE");
    await click("Customize bot avatar");
    await click("Low ears");
    await click("Red");
    await click("Cancel");
    expect(changed).not.toHaveBeenCalled();
    await click("Customize bot avatar");
    expect(button("Pointed").getAttribute("aria-pressed")).toBe("true");
    expect(button("Blue").getAttribute("aria-pressed")).toBe("true");
  });
  it("keeps a reset photo removed when the appearance editor saves", async () => {
    const photo = "data:image/png;base64,aGVsbG8=";
    await render(photo);
    await click("Customize bot avatar");
    await click("Upload a photo");
    await click("Reset");
    expect(changed).not.toHaveBeenCalled();
    await click("Save");
    expect(changed.mock.calls.at(-1)?.[0]).not.toBe(photo);
    expect(container.querySelector("img")).toBeNull();
  });
  it("leaves photos intact on open and cancel", async () => {
    const photo = "data:image/png;base64,aGVsbG8=";
    await render(photo);
    await click("Customize bot avatar");
    expect(document.querySelector('[data-testid="avatar-studio"] img')?.getAttribute("src")).toBe(
      photo,
    );
    await click("Cancel");
    expect(changed).not.toHaveBeenCalled();
    expect(container.querySelector("img")?.getAttribute("src")).toBe(photo);
  });
  it("keeps a photo when only the saved pair or koala color changes", async () => {
    const photo = "data:image/png;base64,aGVsbG8=";
    await render(photo);
    await click("Customize bot avatar");
    await click("Large ears");
    await click("Shield");
    await click("Gray");
    await click("Save");
    expect(changed).toHaveBeenLastCalledWith(photo, "rakazo", { ears: "grandi", nose: "scudo" });
    expect(container.querySelector("img")?.getAttribute("src")).toBe(photo);
  });
  it("cancels an explicit switch from a photo to the koala", async () => {
    const photo = "data:image/png;base64,aGVsbG8=";
    await render(photo);
    await click("Customize bot avatar");
    await click("Use Koala");
    expect(document.querySelector('[data-testid="avatar-studio"] img')).toBeNull();
    await click("Cancel");
    expect(changed).not.toHaveBeenCalled();
    expect(container.querySelector("img")?.getAttribute("src")).toBe(photo);
  });
  it("keeps an uploaded photo in the draft until Save", async () => {
    const photo = "data:image/webp;base64,dXBsb2Fk";
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      beginPath() {},
      arc() {},
      clip() {},
      drawImage() {},
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(photo);
    vi.stubGlobal(
      "FileReader",
      class {
        onload?: (event: unknown) => void;
        readAsDataURL() {
          this.onload?.({ target: { result: photo } });
        }
      },
    );
    vi.stubGlobal(
      "Image",
      class {
        width = 48;
        height = 48;
        onload?: () => void;
        set src(_: string) {
          this.onload?.();
        }
      },
    );
    try {
      await render("#2A92FE");
      await click("Customize bot avatar");
      await click("Upload a photo");
      const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, "files", {
        value: [new File(["image"], "photo.png", { type: "image/png" })],
      });
      await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
      expect(changed).not.toHaveBeenCalled();
      expect(document.querySelector('[data-testid="avatar-studio"] img')?.getAttribute("src")).toBe(
        photo,
      );
      await click("Save");
      expect(changed.mock.calls.at(-1)?.[0]).toBe(photo);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
  it("does not append an empty color to a custom-color caption", async () => {
    await render("#123456");
    await click("Customize bot avatar");
    const captions = [...document.querySelectorAll("div")].filter((el) =>
      el.textContent?.startsWith("Pointed, diamond"),
    );
    expect(captions.some((el) => el.textContent === "Pointed, diamond")).toBe(true);
  });
  it("shows no selected color or color caption while a photo is in the draft", async () => {
    await render("data:image/png;base64,aGVsbG8=");
    await click("Customize bot avatar");
    for (const label of ["Blue", "Gray"]) {
      expect(button(label).getAttribute("aria-pressed")).toBe("false");
    }
    await click("Gray");
    expect(button("Gray").getAttribute("aria-pressed")).toBe("false");
    expect(
      [...document.querySelectorAll("div")].some((el) => el.textContent === "Pointed, diamond"),
    ).toBe(true);
    await click("Use Koala");
    expect(button("Gray").getAttribute("aria-pressed")).toBe("true");
    expect(
      [...document.querySelectorAll("div")].some(
        (el) => el.textContent === "Pointed, diamond, gray",
      ),
    ).toBe(true);
  });
  it("keeps the draft open when saving fails", async () => {
    await render("#2A92FE");
    await click("Customize bot avatar");
    await click("Low ears");
    changed.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    await click("Save");
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Could not save");
    expect(button("Low ears").getAttribute("aria-pressed")).toBe("true");
  });
});
