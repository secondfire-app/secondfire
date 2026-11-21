// @vitest-environment jsdom
import type { ReactElement, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => {
  const Pass = ({ children }: { children?: ReactNode }) => children;
  return {
    cn: (...parts: unknown[]) => parts.filter(Boolean).join(" "),
    DropdownMenu: Pass,
    DropdownMenuGroup: Pass,
    DropdownMenuSub: Pass,
    DropdownMenuLabel: Pass,
    DropdownMenuSeparator: () => null,
    DropdownMenuSubContent: Pass,
    DropdownMenuTrigger: ({
      render,
      children,
    }: {
      render: ReactElement;
      children: ReactNode;
    }) => (
      <button type="button" aria-label={(render.props as { "aria-label"?: string })["aria-label"]}>
        {children}
      </button>
    ),
    DropdownMenuContent: ({ children }: { children: ReactNode }) => (
      <div data-testid="desktop-menu">{children}</div>
    ),
    DropdownMenuSubTrigger: ({ children }: { children: ReactNode }) => (
      <button type="button">{children}</button>
    ),
    DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
      <button type="button" data-desktop-item="" onClick={onClick}>
        {children}
      </button>
    ),
  };
});

const {
  KoalaRowActions,
  settleKoalaSwipe,
  clampKoalaSwipe,
  KOALA_LONG_PRESS_MS,
  KOALA_SWIPE_ACTION_PX,
} = await import("./koala-row-actions");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

function pointer(target: Element, type: string, x: number, y = 0) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(event, "pointerType", { value: "touch" });
  Object.defineProperty(event, "pointerId", { value: 1 });
  act(() => {
    target.dispatchEvent(event);
  });
}

function setup(extra: { moreButton?: boolean } = {}) {
  const calls: string[] = [];
  const action = (id: string, danger = false) => ({
    id,
    label: id,
    icon: null,
    danger,
    onSelect: () => calls.push(id),
  });
  const open = vi.fn();
  act(() =>
    root.render(
      <KoalaRowActions
        label="Azioni per Sito web"
        groups={[
          [action("Fissa")],
          [
            action("Rinomina"),
            {
              id: "move",
              label: "Sposta in un progetto",
              icon: null,
              submenu: { title: "Sposta in", items: [action("Nuovo logo")] },
            },
          ],
          [action("Archivia"), action("Elimina", true)],
        ]}
        leading={action("Fissa")}
        trailing={[action("Archivia"), action("Elimina", true)]}
        preview={<span>Sito web</span>}
        {...extra}
      >
        <button type="button" data-row="" onClick={open}>
          Sito web
        </button>
      </KoalaRowActions>,
    ),
  );
  const row = host.querySelector("[data-row]")!;
  return { calls, open, row };
}

const sheet = () => document.querySelector("[data-koala-row-sheet]");
const menuItems = () =>
  [...document.querySelectorAll("[data-koala-row-sheet] [role=menuitem]")].map(
    (item) => item.textContent,
  );

describe("settleKoalaSwipe", () => {
  it("shows, runs or closes each side", () => {
    expect(settleKoalaSwipe(30, 300, true, 2)).toEqual({ kind: "close" });
    expect(settleKoalaSwipe(50, 300, true, 2)).toEqual({ kind: "open", offset: 80 });
    expect(settleKoalaSwipe(200, 300, true, 2)).toEqual({ kind: "run", side: "leading" });
    expect(settleKoalaSwipe(-50, 300, true, 2)).toEqual({ kind: "open", offset: -160 });
    expect(settleKoalaSwipe(-200, 300, true, 2)).toEqual({ kind: "run", side: "trailing" });
    expect(settleKoalaSwipe(200, 300, false, 2)).toEqual({ kind: "close" });
    expect(settleKoalaSwipe(-200, 300, true, 0)).toEqual({ kind: "close" });
  });
  it("never moves toward a side without actions", () => {
    expect(clampKoalaSwipe(120, 300, false, 2)).toBe(0);
    expect(clampKoalaSwipe(-120, 300, true, 0)).toBe(0);
    expect(clampKoalaSwipe(-900, 300, true, 2)).toBe(-300);
  });
});

describe("KoalaRowActions", () => {
  it("opens the grouped menu on a long press and runs the chosen action", () => {
    const { calls, row } = setup();
    pointer(row, "pointerdown", 100);
    act(() => vi.advanceTimersByTime(KOALA_LONG_PRESS_MS));
    expect(sheet()).not.toBeNull();
    expect(
      document.querySelector("[data-koala-row-sheet] [role=menu]")?.getAttribute("aria-label"),
    ).toBe("Azioni per Sito web");
    expect(document.querySelectorAll("[data-koala-row-sheet] [role=group]")).toHaveLength(3);
    expect(menuItems()).toEqual([
      "Fissa",
      "Rinomina",
      "Sposta in un progetto",
      "Archivia",
      "Elimina",
    ]);
    pointer(row, "pointerup", 100);
    const rename = [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find(
      (item) => item.textContent === "Rinomina",
    );
    act(() => rename?.click());
    expect(calls).toEqual(["Rinomina"]);
    expect(sheet()).toBeNull();
  });

  it("does not open the menu when the finger moves, as when the list scrolls", () => {
    const { row } = setup();
    pointer(row, "pointerdown", 100, 100);
    pointer(row, "pointermove", 100, 100 + 12);
    act(() => vi.advanceTimersByTime(KOALA_LONG_PRESS_MS * 2));
    expect(sheet()).toBeNull();
  });

  it("goes into the submenu and back, then moves", () => {
    const { calls, row } = setup();
    pointer(row, "pointerdown", 100);
    act(() => vi.advanceTimersByTime(KOALA_LONG_PRESS_MS));
    const move = [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find(
      (item) => item.textContent === "Sposta in un progetto",
    );
    act(() => move?.click());
    expect(menuItems()).toEqual(["Sposta in", "Nuovo logo"]);
    const target = [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find(
      (item) => item.textContent === "Nuovo logo",
    );
    act(() => target?.click());
    expect(calls).toEqual(["Nuovo logo"]);
  });

  it("closes the menu with Escape", () => {
    const { row } = setup();
    pointer(row, "pointerdown", 100);
    act(() => vi.advanceTimersByTime(KOALA_LONG_PRESS_MS));
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(sheet()).toBeNull();
  });

  it("a long swipe right pins, and the tap that ends it does not open the row", () => {
    const { calls, open, row } = setup();
    pointer(row, "pointerdown", 0);
    pointer(row, "pointermove", 150);
    pointer(row, "pointerup", 150);
    act(() => (row as HTMLButtonElement).click());
    expect(calls).toEqual(["Fissa"]);
    expect(open).not.toHaveBeenCalled();
  });

  it("a short swipe left shows Archivia and Elimina side by side; a long one archives", () => {
    const { calls, row } = setup();
    pointer(row, "pointerdown", 200);
    pointer(row, "pointermove", 200 - KOALA_SWIPE_ACTION_PX / 2 - 10);
    pointer(row, "pointerup", 200 - KOALA_SWIPE_ACTION_PX / 2 - 10);
    const shown = [...host.querySelectorAll("[data-koala-swipe=trailing]")];
    expect(shown.map((button) => button.textContent)).toEqual(["Archivia", "Elimina"]);
    expect(shown[1]?.className).toContain("bg-destructive");
    act(() => (shown[1] as HTMLButtonElement).click());
    expect(calls).toEqual(["Elimina"]);

    pointer(row, "pointerdown", 300);
    pointer(row, "pointermove", 100);
    pointer(row, "pointerup", 100);
    expect(calls).toEqual(["Elimina", "Archivia"]);
  });

  it("gives the computer a named «…» button whose items run the actions", () => {
    const { calls } = setup({ moreButton: true });
    const more = host.querySelector("button[aria-label='Azioni per Sito web']");
    expect(more).not.toBeNull();
    const archive = [...host.querySelectorAll<HTMLButtonElement>("[data-desktop-item]")].find(
      (item) => item.textContent === "Archivia",
    );
    act(() => archive?.click());
    expect(calls).toEqual(["Archivia"]);
  });
});
