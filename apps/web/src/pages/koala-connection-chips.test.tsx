// @vitest-environment jsdom

import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useKoalaChipCount } from "./koala-connection-chips";

let root: Root;
let container: HTMLDivElement;
let wide = true;
const categories = [
  "Produttività",
  "Comunicazione",
  "Vendite",
  "Finanza",
  "Design",
  "Dati",
  "Legale",
];

function Chips({ room }: { room: number }) {
  const { rowRef, count } = useKoalaChipCount(categories, 6);
  return (
    <div ref={rowRef} data-room={room}>
      {[null, ...categories.slice(0, count)].map((name) => (
        <button key={name ?? "all"} type="button" data-koala-chip={name ?? ""}>
          {name ?? "All"}
        </button>
      ))}
      <output>{count}</output>
    </div>
  );
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: wide && query.includes("min-width"),
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // Every chip 100 wide; the row as wide as its data-room.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.hasAttribute("data-koala-chip") ? 100 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return Number(this.getAttribute("data-room") ?? 0);
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const shown = () => container.querySelector("output")?.textContent;

// Comparison, ritocco 17: on a wide screen the chips are one row and what does not fit goes
// into «Altro»; a phone keeps six chips in a row that scrolls.
it("keeps on the row only the chips that fit beside «Altro»", async () => {
  // All (100) + 3 chips (3 x 108) + «Altro» (112) = 536.
  wide = true;
  await act(async () => root.render(<Chips room={540} />));
  expect(shown()).toBe("3");
  wide = false;
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(<Chips room={540} />));
  expect(shown()).toBe("6");
});
