// @vitest-environment jsdom

import { koalaNoseColors, seededLogoAvatarColor } from "@rakazo/core";
import type { ColorTokens } from "@rakazo/ui-tokens";
import { tokensForAppearance } from "@rakazo/ui-tokens";
import type { ReactNode } from "react";
import { act, createElement, useRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BotAvatarProps } from "../components/bots/bot-avatar";
import { BotAvatar } from "../components/bots/bot-avatar";
import { AvatarScreenFocus } from "./bots/avatar-life";
import { mobileLogoAvatarActivity } from "./bots/logo-avatar-activity";

const nativeProps = vi.hoisted(() => [] as Array<() => Record<string, unknown>>);
const mobileTokens = vi.hoisted(() => ({ current: undefined as ColorTokens | undefined }));
const nativeMotion = vi.hoisted(() => ({
  reduced: true,
  styles: [] as Array<() => { transform: unknown[] }>,
  timings: [] as number[],
}));

vi.mock("react-native", () => ({
  View: ({
    children,
    accessibilityLabel,
    style,
  }: {
    children?: ReactNode;
    accessibilityLabel?: string;
    style?: { borderColor?: string; backgroundColor?: string };
  }) =>
    createElement(
      "div",
      {
        "aria-label": accessibilityLabel,
        "data-border": style?.borderColor,
        "data-background": style?.backgroundColor,
      },
      children,
    ),
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
  Pressable: ({
    children,
    onPress,
    accessible,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    accessible?: boolean;
  }) =>
    createElement(
      "button",
      { type: "button", onClick: onPress, "data-accessible": String(accessible) },
      children,
    ),
  Image: ({ source }: { source: { uri: string } }) => createElement("img", { src: source.uri }),
}));

vi.mock("react-native-reanimated", () => {
  const passthrough = ({ children }: { children?: ReactNode }) =>
    createElement("div", null, children);
  return {
    default: {
      View: passthrough,
      createAnimatedComponent: (component: unknown) => component,
    },
    cancelAnimation: () => undefined,
    Easing: { linear: (value: number) => value, inOut: (value: unknown) => value, cubic: 0 },
    ReduceMotion: { Never: "never" },
    withSpring: (value: unknown) => value,
    useAnimatedProps: (sample: () => Record<string, unknown>) => {
      nativeProps.push(sample);
      return {};
    },
    useDerivedValue: (sample: () => unknown) => ({ value: sample() }),
    useAnimatedStyle: (sample: () => { transform: unknown[] }) => {
      nativeMotion.styles.push(sample);
      return {};
    },
    useReducedMotion: () => nativeMotion.reduced,
    useSharedValue: <T,>(value: T) => useRef({ value }).current,
    withRepeat: (value: unknown) => value,
    withTiming: (value: unknown, options?: { duration: number }) => {
      const duration = options?.duration ?? 0;
      nativeMotion.timings.push(duration);
      return value === 1 && duration > 0 && duration < 1000 ? 0.4 : value;
    },
  };
});

vi.mock("react-native-svg", () => {
  const element =
    (tag: string) =>
    ({
      children,
      ...props
    }: {
      children?: ReactNode;
      d?: string;
      fill?: string;
      stopColor?: string;
      points?: string;
      testID?: string;
    }) =>
      createElement(
        tag,
        {
          "data-d": props.d,
          "data-fill": props.fill,
          "data-stop-color": props.stopColor,
          "data-points": props.points,
          "data-part": props.testID,
        },
        children,
      );
  return {
    default: element("svg"),
    Ellipse: element("ellipse"),
    G: element("g"),
    Path: element("path"),
    Polygon: element("polygon"),
    Rect: element("rect"),
    Defs: element("defs"),
    ClipPath: element("clipPath"),
    Mask: element("mask"),
    LinearGradient: element("linearGradient"),
    RadialGradient: element("radialGradient"),
    Stop: element("stop"),
  };
});

vi.mock("../components/native/native-symbol", () => ({
  NativeSymbol: ({ color }: { color: string }) => createElement("i", { "data-color": color }),
}));
vi.mock("./native/native", () => ({
  useMobileTokens: () =>
    mobileTokens.current ?? {
      background: "#FFF",
      foreground: "#141414",
      sidebar: "#F1F1F1",
      border: "#CCCCCC",
      workingDot: "#3FA266",
      secondary: "#7676801F",
    },
}));

describe("Koala BotAvatar", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
    vi.unstubAllGlobals();
    nativeProps.length = 0;
    nativeMotion.reduced = true;
    nativeMotion.styles.length = 0;
    nativeMotion.timings.length = 0;
    mobileLogoAvatarActivity.clear();
    mobileTokens.current = undefined;
  });

  function render(
    color: string,
    avatarSet?: "organic" | "rakazo",
    props: Partial<BotAvatarProps> = {},
    focused = true,
  ) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const avatar = (
      <BotAvatar color={color} avatarSet={avatarSet} identity="bot-1" size={42} {...props} />
    );
    act(() =>
      root?.render(
        focused ? (
          avatar
        ) : (
          <AvatarScreenFocus navigation={{ isFocused: () => false, addListener: () => () => {} }}>
            {avatar}
          </AvatarScreenFocus>
        ),
      ),
    );
    return container;
  }

  it.each([undefined, "organic", "rakazo"] as const)(
    "renders every non-photo set %s as the six-part Koala",
    (avatarSet) => {
      const node = render("#2A92FE::shape_3", avatarSet);
      expect(
        [...node.querySelectorAll("g[data-part]")].map((part) => part.getAttribute("data-part")),
      ).toEqual([
        "corpo",
        "orecchio-sinistro",
        "orecchio-destro",
        "testa",
        "naso",
        "occhio-sinistro",
        "occhio-destro",
      ]);
      expect(node.querySelectorAll("polygon, radialGradient, img")).toHaveLength(0);
      expect(node.querySelectorAll("linearGradient")).toHaveLength(1);
      expect(node.querySelectorAll('[data-part="testa"] path')).toHaveLength(4);
    },
  );
  it("uses saved ears, nose and fur, with color only in the nose", () => {
    const node = render("#94A3B8", "organic", {
      koalaAppearance: { ears: "ciuffo", nose: "triangolo", fur: "chiaro" },
    });
    expect(node.querySelector('[data-part="orecchio-sinistro"]')?.innerHTML).toContain(
      "-3.00 27.20",
    );
    expect(node.querySelector('[data-part="naso"] path')?.getAttribute("data-d")).toContain(
      "M21.51 27.72",
    );
    expect(
      [...node.querySelectorAll("stop")].map((stop) => stop.getAttribute("data-stop-color")),
    ).toEqual(["#B4BFCD", "#7C899B"]);
    expect(
      node.querySelector('[data-part="occhio-sinistro"] rect')?.getAttribute("data-fill"),
    ).toBe("#0B0B0B");
    expect(node.querySelector('[data-part="testa"] path')?.getAttribute("data-fill")).toBe(
      "#FFFFFF",
    );
  });
  it("draws medium fur, and light fur again for a color medium fur does not allow", () => {
    const medium = { ears: "classiche", nose: "classico", fur: "medio" } as const;
    expect(
      render("#2A92FE", "organic", { koalaAppearance: medium })
        .querySelector('[data-part="testa"] path')
        ?.getAttribute("data-fill"),
    ).toBe("#D6D6D6");
    act(() => root?.unmount());
    expect(
      render("#00C972", "organic", { koalaAppearance: medium })
        .querySelector('[data-part="testa"] path')
        ?.getAttribute("data-fill"),
    ).toBe("#FFFFFF");
  });
  it("has its dark tile in the light theme only", () => {
    mobileTokens.current = tokensForAppearance("light");
    expect(render("#2A92FE").querySelector("svg > rect")?.getAttribute("data-fill")).toBe(
      "#0B0B0B",
    );
    act(() => root?.unmount());
    mobileTokens.current = tokensForAppearance("dark");
    expect(render("#2A92FE").querySelector("svg > rect")).toBeNull();
  });
  it("uses the shared seed color when the bot has no saved color", () => {
    const node = render("", "organic");
    expect(node.querySelector("stop")?.getAttribute("data-stop-color")).toBe(
      koalaNoseColors(seededLogoAvatarColor("bot-1")).top,
    );
  });
  it("keeps an uploaded photo and its muted badge", () => {
    const node = render("data:image/png;base64,abc", "organic", { muted: true });
    expect(node.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,abc");
    expect(node.querySelector("svg")).toBeNull();
    expect(node.querySelector('[aria-label="Notifications silenced"]')).not.toBeNull();
  });
  it.each([
    "idle",
    "reading",
    "thinking",
    "writing",
    "computer",
    "working",
    "waiting",
    "error",
  ] as const)("sends finite six-value SVG matrices for %s", (activity) => {
    nativeMotion.reduced = false;
    render("#2A92FE", "organic", { activity, motion: "running" });
    const values = nativeProps.map((sample) => sample().matrix).filter(Array.isArray);
    // The whole koala, the two ears and the two eyes: five parts move.
    expect(values).toHaveLength(5);
    for (const matrix of values) {
      expect(matrix).toHaveLength(6);
      expect(matrix.every(Number.isFinite)).toBe(true);
    }
  });
  it.each(["light", "dark"] as const)("keeps the muted badge in the %s theme", (theme) => {
    mobileTokens.current = tokensForAppearance(theme);
    const node = render("#2A92FE", "organic", { muted: true });
    expect(
      node.querySelector('[aria-label="Notifications silenced"]')?.getAttribute("data-background"),
    ).toBe(mobileTokens.current.background);
  });
});
