// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryMap } from "./MemoryMap";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
    Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
      (value === 1 ? one : other).replace("#", String(value)),
  };
});
vi.mock("@rakazo/ui-web", () => ({ LogoAvatar: () => null }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
Object.defineProperty(document, "fonts", { value: { ready: Promise.resolve() } });
Object.defineProperty(SVGElement.prototype, "getBBox", {
  value: () => ({ x: 0, y: -12, width: 70, height: 15 }),
});
vi.stubGlobal("matchMedia", () => ({
  matches: true,
  addEventListener() {},
  removeEventListener() {},
}));
const sheets = [0, 1, 2].map((index) => ({
  path: `agent/${index}.md`,
  folder: "agent",
  agentName: "Agent",
  title: index ? `Note ${index}` : "Cliente Rossi",
  description: "Invented",
  saidBy: null,
  saidAt: null,
  updatedAt: "2026-11-16",
  revision: "1",
  color: "#2A92FE",
  links: index === 1 ? ["agent/0.md"] : [],
}));
let cleanup: (() => void) | undefined;
afterEach(async () => {
  await act(() => cleanup?.());
});
async function render(selected: string | null, query = "") {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanup = () => {
    root.unmount();
    container.remove();
  };
  const onSelect = vi.fn();
  await act(async () =>
    root.render(
      <MemoryMap
        sheets={sheets}
        selected={selected}
        onSelect={onSelect}
        query={query}
        setQuery={() => {}}
        results={[]}
        searchError={null}
        mobile
      />,
    ),
  );
  return { container, onSelect };
}
it("keeps the selected node and its incoming neighbor lit, dimming unrelated sheets", async () => {
  const { container, onSelect } = await render("agent/0.md");
  expect(
    [...container.querySelectorAll('.memory-node[data-lit="true"]')].map((node) =>
      node.getAttribute("aria-label"),
    ),
  ).toEqual(["Cliente Rossi", "Note 1"]);
  expect(
    container.querySelector('.memory-node[data-lit="false"]')?.getAttribute("aria-label"),
  ).toBe("Note 2");
  await act(() =>
    container
      .querySelector('.memory-node[aria-label="Note 2"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  );
  expect(onSelect).toHaveBeenCalledWith("agent/2.md");
});
it("searches titles locally from two characters and preserves the graph", async () => {
  const { container } = await render(null, "cliente");
  expect(container.querySelectorAll(".memory-node")).toHaveLength(3);
  expect(container.querySelectorAll('.memory-node[data-lit="true"]')).toHaveLength(1);
  expect(container.querySelector('.memory-node[data-lit="true"]')?.getAttribute("aria-label")).toBe(
    "Cliente Rossi",
  );
  expect(container.querySelector(".memory-map")?.getAttribute("data-reduced-motion")).toBe("true");
});
it("announces an empty title search without moving or removing the sheets", async () => {
  const { container } = await render(null, "missing");
  expect(container.querySelector(".memory-search-count")?.textContent).toBe("No sheets");
  expect(container.querySelectorAll(".memory-node")).toHaveLength(3);
  expect(container.querySelectorAll('.memory-node[data-lit="true"]')).toHaveLength(0);
});
