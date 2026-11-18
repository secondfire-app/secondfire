// @vitest-environment jsdom

import type { BotAvatarSet, KoalaAppearance } from "@rakazo/contracts";
import { BOT_COLORS } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { KoalaAppearanceEditor as AvatarStudioPopover } from "./koala-appearance-editor";
import { KoalaRosterProvider } from "./koala-roster";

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
  const [appearance, setAppearance] = useState<KoalaAppearance>({
    ears: "piegate",
    nose: "largo",
    fur: "chiaro",
  });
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
    await click("Ears: Fringed");
    await click("Nose: Triangle");
    await click("Color: Gray");
    expect(changed).not.toHaveBeenCalled();
    const previews = document.querySelectorAll(
      '[data-testid="avatar-studio"] svg[data-nose="triangolo"]',
    );
    expect(previews.length).toBeGreaterThan(5);
    expect(previews[0]?.outerHTML).toContain('stop-color="#B4BFCD"');
    await click("Save");
    expect(changed).toHaveBeenLastCalledWith("#94A3B8", "rakazo", {
      ears: "ciuffo",
      nose: "triangolo",
      fur: "chiaro",
    });
    await click("Customize bot avatar");
    expect(button("Ears: Fringed").getAttribute("aria-pressed")).toBe("true");
    expect(button("Nose: Triangle").getAttribute("aria-pressed")).toBe("true");
  });
  it("discards draft changes on Cancel", async () => {
    await render("#2A92FE");
    await click("Customize bot avatar");
    await click("Ears: Small and high");
    await click("Color: Red");
    await click("Cancel");
    expect(changed).not.toHaveBeenCalled();
    await click("Customize bot avatar");
    expect(button("Ears: Folded").getAttribute("aria-pressed")).toBe("true");
    expect(button("Color: Blue").getAttribute("aria-pressed")).toBe("true");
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
    await click("Ears: Fringed");
    await click("Nose: Triangle");
    await click("Color: Gray");
    await click("Save");
    expect(changed).toHaveBeenLastCalledWith(photo, "rakazo", {
      ears: "ciuffo",
      nose: "triangolo",
      fur: "chiaro",
    });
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
      el.textContent?.startsWith("Folded, wide, light"),
    );
    expect(captions.some((el) => el.textContent === "Folded, wide, light")).toBe(true);
  });
  it("shows no selected color or color caption while a photo is in the draft", async () => {
    await render("data:image/png;base64,aGVsbG8=");
    await click("Customize bot avatar");
    for (const label of ["Color: Blue", "Color: Gray"]) {
      expect(button(label).getAttribute("aria-pressed")).toBe("false");
    }
    await click("Color: Gray");
    expect(button("Color: Gray").getAttribute("aria-pressed")).toBe("false");
    expect(
      [...document.querySelectorAll("div")].some((el) => el.textContent === "Folded, wide, light"),
    ).toBe(true);
    await click("Use Koala");
    expect(button("Color: Gray").getAttribute("aria-pressed")).toBe("true");
    expect(
      [...document.querySelectorAll("div")].some(
        (el) => el.textContent === "Folded, wide, light, gray",
      ),
    ).toBe(true);
  });
  it("names every choice by its row, and shows the large koala changing", async () => {
    await render("#2A92FE");
    await click("Customize bot avatar");
    const rows = document.querySelector('[data-testid="koala-look-rows"]')!;
    expect([...rows.querySelectorAll("legend")].map((legend) => legend.textContent)).toEqual([
      "Ears",
      "Nose",
      "Fur",
      "Color",
    ]);
    expect(
      [...rows.querySelectorAll("button")].map((choice) => choice.getAttribute("aria-label")),
    ).toEqual([
      "Ears: Round",
      "Ears: Folded",
      "Ears: Fringed",
      "Ears: Small and high",
      "Nose: Classic nose",
      "Nose: Wide",
      "Nose: Long",
      "Nose: Triangle",
      "Nose: Small nose",
      "Fur: Light",
      "Fur: Medium",
      "Color: White",
      "Color: Violet",
      "Color: Green",
      "Color: Orange",
      "Color: Cyan",
      "Color: Blue",
      "Color: Yellow",
      "Color: Brown",
      "Color: Red",
      "Color: Pink",
      "Color: Gray",
    ]);
    const large = () => document.querySelector('[data-testid="avatar-studio"] svg[width="112"]')!;
    expect(large().getAttribute("data-fur")).toBe("chiaro");
    await click("Fur: Medium");
    expect(large().getAttribute("data-fur")).toBe("medio");
    await click("Ears: Round");
    expect(large().getAttribute("data-ears")).toBe("classiche");
    await click("Save");
    expect(changed).toHaveBeenLastCalledWith("#2A92FE", "rakazo", {
      ears: "classiche",
      nose: "largo",
      fur: "medio",
    });
  });
  it("turns off gray, green, aqua and brown on medium fur, with the reason", async () => {
    await render("#2A92FE");
    await click("Customize bot avatar");
    await click("Fur: Medium");
    for (const label of ["Color: Gray", "Color: Green", "Color: Cyan", "Color: Brown"]) {
      expect(button(label).getAttribute("aria-disabled")).toBe("true");
      expect(button(label).title).toBe("Not available on medium fur");
      const reason = document.getElementById(button(label).getAttribute("aria-describedby")!);
      expect(reason?.textContent).toBe("Colors turned off are not available on medium fur.");
      expect(reason?.hidden).toBe(false);
      await click(label);
      expect(button(label).getAttribute("aria-pressed")).toBe("false");
    }
    expect(button("Color: Blue").getAttribute("aria-pressed")).toBe("true");
    expect(button("Color: Red").getAttribute("aria-disabled")).toBeNull();
    await click("Fur: Light");
    expect(button("Color: Green").getAttribute("aria-disabled")).toBeNull();
    expect(document.body.textContent).not.toContain("Colors turned off");
  });
  it("shows the card's koala without a pencil: «Modifica» is the one key to edit", async () => {
    // Comparison, ritocco 14: the koala opens its appearance when touched, but carries no badge.
    await render("#2A92FE");
    const trigger = button("Customize bot avatar");
    expect(trigger.querySelector("svg.lucide-pencil")).toBeNull();
    expect(trigger.querySelectorAll("svg").length).toBe(1);
  });
  it("turns medium fur off with a color it does not allow, with the reason, in that color", async () => {
    await render("#00C972");
    await click("Customize bot avatar");
    const medium = button("Fur: Medium");
    // Comparison, point 6: the tile shows the chosen color and is turned off, like a color.
    expect(medium.getAttribute("aria-disabled")).toBe("true");
    expect(medium.title).toBe("Not available with this color");
    expect(medium.querySelector("svg")?.getAttribute("data-color")?.toLowerCase()).toBe("#00c972");
    const reason = document.getElementById(medium.getAttribute("aria-describedby")!);
    expect(reason?.textContent).toBe("Medium fur is not available with this color.");
    await click("Fur: Medium");
    expect(button("Fur: Light").getAttribute("aria-pressed")).toBe("true");
    expect(medium.getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector('[role="status"]')).toBeNull();
    await click("Ears: Round");
    await click("Save");
    expect(changed).toHaveBeenLastCalledWith("#00C972", "rakazo", {
      ears: "classiche",
      nose: "largo",
      fur: "chiaro",
    });
  });
  it("«A sorpresa» proposes a look and a color nobody in the company wears", async () => {
    const taken = { koalaAppearance: { ears: "piegate", nose: "largo", fur: "chiaro" } };
    const roster = BOT_COLORS.filter((color) => color !== "#FF781C").map((color) => ({
      ...taken,
      color,
    }));
    await act(async () =>
      root.render(
        <KoalaRosterProvider value={roster}>
          <Harness value="#2A92FE" />
        </KoalaRosterProvider>,
      ),
    );
    await click("Customize bot avatar");
    // A 44 px target at every width.
    expect(button("Surprise me").className).toContain("min-h-11");
    expect(button("Surprise me").className).not.toMatch(/sm:min-h-(?!11)/);
    await click("Surprise me");
    expect(button("Color: Orange").getAttribute("aria-pressed")).toBe("true");
    await click("Save");
    const [color, , look] = changed.mock.lastCall!;
    expect(color).toBe("#FF781C");
    expect(look).not.toMatchObject({ ears: "piegate", nose: "largo" });
  });
  it("opens on a look it does not know, showing the starting koala", async () => {
    function Unknown() {
      return (
        <AvatarStudioPopover
          value="#2A92FE"
          name="Legale"
          identity="sample-bot"
          koalaAppearance={{ ears: "nuove", nose: "nuovo", fur: "scuro" } as never}
          onChange={(next, nextSet, nextAppearance) => changed(next, nextSet, nextAppearance)}
        />
      );
    }
    await act(async () => root.render(<Unknown />));
    await click("Customize bot avatar");
    expect(button("Ears: Round").getAttribute("aria-pressed")).toBe("true");
    expect(button("Nose: Classic nose").getAttribute("aria-pressed")).toBe("true");
    expect(button("Fur: Light").getAttribute("aria-pressed")).toBe("true");
    expect(
      [...document.querySelectorAll("div")].some(
        (el) => el.textContent === "Round, classic nose, light, blue",
      ),
    ).toBe(true);
    await click("Save");
    expect(changed).toHaveBeenLastCalledWith("#2A92FE", "rakazo", {
      ears: "classiche",
      nose: "classico",
      fur: "chiaro",
    });
  });
  it("keeps the draft open when saving fails", async () => {
    await render("#2A92FE");
    await click("Customize bot avatar");
    await click("Ears: Small and high");
    changed.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    await click("Save");
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Could not save");
    expect(button("Ears: Small and high").getAttribute("aria-pressed")).toBe("true");
  });
});
