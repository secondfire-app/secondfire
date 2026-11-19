// @vitest-environment jsdom

import { koalaDrawing, koalaFacetPaths, koalaFurTones } from "@rakazo/core";
import type { ReactNode } from "react";
import { act, createElement, useRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaAvatar } from "../components/koala-avatar";
import { GroupSeats } from "../components/thread/header/group-seats";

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
    LinearGradient: element("LinearGradient"),
    Mask: element("Mask"),
    Path: element("Path"),
    Polygon: element("Polygon"),
    Rect: element("Rect"),
    Stop: element("Stop"),
    Text: element("Text"),
  };
});
vi.mock("./native/native", () => ({
  native: { systemTertiaryLabel: "tertiary", fill: "fill" },
  useResolvedAppearance: () => "light",
  useMobileTokens: () => ({ background: "#FFFFFF", foreground: "#141414" }),
}));

vi.mock("react-native-reanimated", () => ({
  default: { createAnimatedComponent: (component: unknown) => component },
  useReducedMotion: () => true,
  useSharedValue: <T,>(value: T) => useRef({ value }).current,
  useAnimatedProps: (sample: () => unknown) => sample(),
  cancelAnimation: () => {},
}));
vi.mock("./bots/avatar-life", () => ({ useAvatarOnScreen: () => true }));
vi.mock("./bots/logo-avatar-clock", () => ({ useLogoAvatarClock: () => ({ value: 0 }) }));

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
  const facets = (appearance: Parameters<typeof koalaDrawing>[0], color: string) => {
    const drawing = koalaDrawing(appearance, color, 56, true);
    return [drawing.leftEar, drawing.rightEar, drawing.head].flatMap((part) =>
      koalaFacetPaths(part).map((path) => path.d),
    );
  };
  const drawn = (node: Element) =>
    [...node.querySelectorAll("svg-path")]
      .map((path) => path.getAttribute("data-d"))
      .filter((d) => d?.endsWith("Z") && !d.includes("C"));
  it.each(["#94A3B8", "#94A3B8::shape_3"])("uses the saved Koala parts for %s", (color) => {
    const look = { ears: "ciuffo", nose: "largo", fur: "chiaro" } as const;
    act(() =>
      root.render(<GroupSeats members={[{ botId: "one", color, koalaAppearance: look }]} />),
    );
    expect(drawn(container)).toEqual(facets(look, "#94A3B8"));
    // Koala fork (19/11/2026): the color is the fur's; every nose is the same dark one.
    expect(
      container.querySelector('[data-testid="naso"] svg-path')?.getAttribute("data-fill"),
    ).toBe("url(#koala-naso-3A3A3C-0B0B0B)");
    expect(
      container
        .querySelector('[data-testid="occhio-sinistro"] svg-rect')
        ?.getAttribute("data-fill"),
    ).toBe("#0B0B0B");
  });
  it("keeps each of two seats' own look and fur color", () => {
    const members = [
      {
        botId: "one",
        color: "#94A3B8",
        koalaAppearance: { ears: "piegate", nose: "classico", fur: "chiaro" },
      },
      {
        botId: "two",
        color: "#FFAF38",
        koalaAppearance: { ears: "alte", nose: "triangolo", fur: "medio" },
      },
    ] as const;
    act(() => root.render(<GroupSeats members={members} />));
    const seats = [...container.querySelector("svg-svg")!.children].filter(
      (el) => el.tagName === "SVG-G",
    );
    expect(seats).toHaveLength(2);
    for (const [index, member] of members.entries()) {
      expect(drawn(seats[index]!)).toEqual(facets(member.koalaAppearance, member.color));
      expect(
        seats[index]!.querySelector('[data-testid="naso"] svg-path')?.getAttribute("data-fill"),
      ).toBe("url(#koala-naso-3A3A3C-0B0B0B)");
      expect(
        seats[index]!.querySelector('[data-testid="testa"] svg-path')?.getAttribute("data-fill"),
      ).toBe(koalaFurTones(member.color, member.koalaAppearance.fur).t1);
    }
  });
  it.each(["", "not-a-color", "#zzzzzz", "#zzzzzz::shape_2"])(
    "matches the normal avatar nose for unrecognized color %j",
    (color) => {
      const members = [
        { botId: "one", color },
        { botId: "two", color },
      ];
      act(() =>
        root.render(
          <>
            <GroupSeats members={members} />
            {members.map((member) => (
              <div key={member.botId} data-normal={member.botId}>
                <KoalaAvatar
                  identity={member.botId}
                  color={color}
                  size={28}
                  activity="idle"
                  motion="static"
                />
              </div>
            ))}
          </>,
        ),
      );
      const seats = [...container.querySelector("svg-svg")!.children].filter(
        (el) => el.tagName === "SVG-G",
      );
      const nose = (node: Element) =>
        node.querySelector('[data-testid="naso"] svg-path')!.getAttribute("data-fill");
      for (const [index, member] of members.entries()) {
        expect(nose(seats[index]!)).toBe(
          nose(container.querySelector(`[data-normal="${member.botId}"]`)!),
        );
      }
    },
  );
  it("keeps an uploaded photo instead of Koala parts", () => {
    const photo = "data:image/png;base64,aGVsbG8=";
    act(() => root.render(<GroupSeats members={[{ botId: "photo", color: photo }]} />));
    expect(container.querySelector("svg-image")?.getAttribute("data-href")).toBe(
      JSON.stringify({ uri: photo }),
    );
    expect(container.querySelector('[data-testid="naso"]')).toBeNull();
  });
});
