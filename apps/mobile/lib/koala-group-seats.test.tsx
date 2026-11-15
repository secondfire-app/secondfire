// @vitest-environment jsdom

import { koalaLogoParts } from "@rakazo/core";
import type { ReactNode } from "react";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GroupSeats } from "../components/group-seats";

type Props = Record<string, unknown> & { children?: ReactNode; style?: unknown };

vi.mock("react-native", () => ({
  View: ({ children, style }: Props) =>
    createElement("div", { "data-style": JSON.stringify(style) }, children),
}));
// Each drawing primitive renders as an element of its own name, with its props as attributes.
vi.mock("react-native-svg", () => {
  const element =
    (name: string) =>
    ({ children, ...props }: Props) =>
      createElement(
        `svg-${name.toLowerCase()}`,
        Object.fromEntries(
          Object.entries(props).map(([key, value]) => [
            `data-${key.toLowerCase()}`,
            typeof value === "object" ? JSON.stringify(value) : String(value),
          ]),
        ),
        children,
      );
  return {
    default: element("Svg"),
    Circle: element("Circle"),
    ClipPath: element("ClipPath"),
    Defs: element("Defs"),
    Ellipse: element("Ellipse"),
    G: element("G"),
    Image: element("Image"),
    Mask: element("Mask"),
    Path: element("Path"),
    Polygon: element("Polygon"),
    Rect: element("Rect"),
    Text: element("Text"),
  };
});
vi.mock("../lib/native", () => ({
  native: { systemTertiaryLabel: "tertiary", fill: "fill" },
  useResolvedAppearance: () => "light",
  useMobileTokens: () => ({ background: "#FFFFFF", foreground: "#141414" }),
}));

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe("Koala group seats", () => {
  it.each(["#94A3B8", "#94A3B8::shape_3"])("uses the saved Koala parts for %s", (color) => {
    const pair = { ears: "punta", nose: "rombo" } as const;
    act(() =>
      root.render(<GroupSeats members={[{ botId: "one", color, koalaAppearance: pair }]} />),
    );
    const parts = koalaLogoParts(pair);
    expect(
      Array.from(container.querySelectorAll("svg-polygon"), (p) => p.getAttribute("data-points")),
    ).toEqual(parts.flatMap((part) => part.polygons.map((polygon) => polygon.points)));
    expect(
      container.querySelector('[data-testid="naso"] svg-polygon')?.getAttribute("data-fill"),
    ).toBe("#64748B");
    expect(
      container
        .querySelector('[data-testid="occhio-sinistro"] svg-polygon')
        ?.getAttribute("data-fill"),
    ).toBe("#0B0B0B");
  });
  it("keeps an uploaded photo instead of Koala parts", () => {
    const photo = "data:image/png;base64,aGVsbG8=";
    act(() => root.render(<GroupSeats members={[{ botId: "photo", color: photo }]} />));
    expect(container.querySelector("svg-image")?.getAttribute("data-href")).toBe(
      JSON.stringify({ uri: photo }),
    );
    expect(container.querySelector("svg-polygon")).toBeNull();
  });
});
