// @vitest-environment jsdom

import { AVATAR_POKE_SECONDS, AVATAR_POKES } from "@rakazo/core";
import type { ReactNode } from "react";
import { act, createElement, useRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityMark } from "../components/bots/activity-mark";
import { BotAvatar } from "../components/bots/bot-avatar";
import {
  AvatarRow,
  AvatarScreenFocus,
  AvatarViewportScope,
  createAvatarViewport,
  MORPH_SPRING,
} from "./bots/avatar-life";

const motion = vi.hoisted(() => ({
  reducedMotion: false,
  /** Every timing started: [target, duration]. */
  timings: [] as Array<[unknown, number]>,
  /** Every spring started: [target, config]. */
  springs: [] as Array<[unknown, Record<string, number> | undefined]>,
  cancelled: 0,
}));

vi.mock("react-native-reanimated", () => {
  const passthrough = ({ children, style }: { children?: ReactNode; style?: unknown }) =>
    createElement(
      "div",
      { "data-opacity": Object.assign({}, ...[style].flat()).opacity },
      children,
    );
  const easing = (value: unknown) => value;
  const fade = { duration: () => ({}) };
  return {
    default: { View: passthrough, createAnimatedComponent: () => passthrough },
    cancelAnimation: () => {
      motion.cancelled += 1;
    },
    Easing: { in: easing, out: easing, inOut: easing, quad: 0, cubic: 0, linear: 0 },
    FadeIn: fade,
    FadeOut: fade,
    ReduceMotion: { Never: "never" },
    useAnimatedProps: (worklet: () => unknown) => worklet(),
    useAnimatedStyle: (worklet: () => unknown) => worklet(),
    useReducedMotion: () => motion.reducedMotion,
    useSharedValue: <T,>(value: T) => useRef({ value }).current,
    withRepeat: (value: unknown) => value,
    withSpring: (value: unknown, config?: Record<string, number>) => {
      motion.springs.push([value, config]);
      return value;
    },
    withTiming: (value: unknown, config?: { duration?: number }) => {
      motion.timings.push([value, config?.duration ?? 0]);
      return value;
    },
  };
});
vi.mock("react-native-svg", () => {
  const element = ({ children, fill }: { children?: ReactNode; fill?: string }) =>
    createElement("div", { "data-fill": fill }, children);
  return {
    default: element,
    Defs: element,
    Ellipse: element,
    G: element,
    LinearGradient: element,
    Path: element,
    Polygon: element,
    Rect: element,
    Stop: element,
  };
});
vi.mock("react-native", () => ({
  View: ({
    children,
    accessibilityLabel,
    style,
  }: {
    children?: ReactNode;
    accessibilityLabel?: string;
    style?: { width?: number; backgroundColor?: string; borderColor?: string };
  }) =>
    createElement(
      "div",
      {
        "aria-label": accessibilityLabel,
        "data-width": style?.width,
        "data-bg": style?.backgroundColor,
        "data-ring": style?.borderColor,
      },
      children,
    ),
  Pressable: ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, children),
  Image: () => null,
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock("../components/native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("./native/native", () => ({
  useMobileTokens: () => ({
    mutedForeground: "#888",
    background: "#FFF",
    workingDot: "#3FA266",
    secondary: "#EEE",
  }),
}));

const SHAPE = "#2A92FE::shape_2";

describe("Koala motion on mobile", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    motion.reducedMotion = false;
    motion.timings = [];
    motion.springs = [];
    motion.cancelled = 0;
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const render = (node: ReactNode) => act(() => root.render(node));
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  // The shared clock runs for a day; the avatar samples its looping tracks from that clock.
  const clockStarted = () =>
    motion.timings.some(([, duration]) => duration === 24 * 60 * 60 * 1000);
  const workingDot = () => container.querySelector('[aria-label="Working"]');

  it("keeps a resting inbox avatar a still picture: no clock, no blink", () => {
    render(<BotAvatar color={SHAPE} identity="bot-1" size={62} motion="lazy" />);
    wait(30_000);
    expect(clockStarted()).toBe(false);
  });

  it.each([
    ["a shipped shape", SHAPE],
    ["an organic avatar", "#FF781C"],
  ] as const)("plays %s's working clips in the inbox while its bot works", (_, color) => {
    render(<BotAvatar color={color} identity="bot-1" size={62} status="running" motion="lazy" />);
    expect(clockStarted()).toBe(true);
  });

  it("keeps every other avatar still, even while its bot works, and keeps the working dot", () => {
    render(<BotAvatar color={SHAPE} identity="bot-1" size={28} status="running" />);
    wait(30_000);
    expect(clockStarted()).toBe(false);
    expect(workingDot()).not.toBeNull();
  });

  it("shows the thinking pose while waiting without claiming active work", () => {
    render(
      <BotAvatar color={SHAPE} identity="bot-1" size={62} status="waiting_input" motion="lazy" />,
    );
    expect(clockStarted()).toBe(true);
    expect(workingDot()).toBeNull();
  });

  it("keeps the Koala while writing and resumes its active pose afterwards", () => {
    render(
      <BotAvatar color={SHAPE} identity="bot-1" size={28} status="running" motion="running" />,
    );
    render(
      <BotAvatar
        color={SHAPE}
        identity="bot-1"
        size={28}
        status="running"
        motion="running"
        composing
      />,
    );
    expect(motion.springs).not.toContainEqual([1, MORPH_SPRING]);
    render(
      <BotAvatar color={SHAPE} identity="bot-1" size={28} status="running" motion="running" />,
    );
    expect(clockStarted()).toBe(true);
  });

  it("drops the chat header's working dot while the bot writes, and keeps it a still picture", () => {
    render(<BotAvatar color={SHAPE} identity="bot-1" size={28} status="running" composing />);
    expect(workingDot()).toBeNull();
    expect(clockStarted()).toBe(false);
  });

  it("lets the call card blink at rest, without moving", () => {
    render(<BotAvatar color={SHAPE} identity="bot-1" size={28} motion="live" />);
    expect(clockStarted()).toBe(true);
  });

  it("keeps a busy Koala still under Reduce Motion", () => {
    motion.reducedMotion = true;
    render(<BotAvatar color={SHAPE} identity="bot-1" size={62} status="running" motion="lazy" />);
    expect(clockStarted()).toBe(false);
  });

  it("keeps a writing bot's face under Reduce Motion instead of turning it into moving dots", () => {
    motion.reducedMotion = true;
    render(
      <BotAvatar
        color={SHAPE}
        identity="bot-1"
        size={28}
        status="running"
        motion="running"
        composing
      />,
    );
    expect(motion.springs).not.toContainEqual([1, MORPH_SPRING]);
  });

  it("keeps tiny and photo avatars still", () => {
    render(
      <>
        <BotAvatar color={SHAPE} identity="bot-1" size={23} status="running" motion="lazy" />
        <BotAvatar
          color="data:image/png;base64,AAAA"
          identity="bot-2"
          size={62}
          status="running"
          motion="lazy"
        />
      </>,
    );
    expect(clockStarted()).toBe(false);
  });

  it.each(["live", "running"] as const)(
    "keeps a koala below 24 px still even where avatars %s: not even a blink",
    (mode) => {
      render(<BotAvatar color={SHAPE} identity="bot-1" size={20} status="running" motion={mode} />);
      expect(clockStarted()).toBe(false);
    },
  );

  it("stops the Koala clock when a lazy row finishes", () => {
    render(<BotAvatar color={SHAPE} identity="bot-1" size={62} status="running" motion="lazy" />);
    const cancelled = motion.cancelled;
    render(<BotAvatar color={SHAPE} identity="bot-1" size={62} status="completed" motion="lazy" />);
    expect(motion.cancelled).toBeGreaterThan(cancelled);
    wait(1400);
    expect(motion.cancelled).toBeGreaterThan(cancelled);
  });

  it("freezes a list row's avatar while it is scrolled out of view", () => {
    const viewport = createAvatarViewport();
    render(
      <AvatarViewportScope viewport={viewport}>
        <AvatarRow id="bot-1">
          <BotAvatar color={SHAPE} identity="bot-1" size={62} status="running" motion="lazy" />
        </AvatarRow>
      </AvatarViewportScope>,
    );
    expect(clockStarted()).toBe(false);
    act(() => viewport.update(["bot-1"]));
    expect(clockStarted()).toBe(true);
  });

  it("stops on a screen behind the visible one and resumes on return", () => {
    let focused = false;
    const listeners = new Set<() => void>();
    const navigation = {
      isFocused: () => focused,
      addListener: (_event: "focus" | "blur", listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    render(
      <AvatarScreenFocus navigation={navigation}>
        <BotAvatar color={SHAPE} identity="bot-1" size={62} status="running" motion="lazy" />
      </AvatarScreenFocus>,
    );
    expect(clockStarted()).toBe(false);
    focused = true;
    act(() => {
      for (const listener of listeners) listener();
    });
    expect(clockStarted()).toBe(true);
  });
});

describe("Koala activity mark", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    motion.reducedMotion = false;
    motion.timings = [];
    motion.springs = [];
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const render = (node: ReactNode) => act(() => root.render(node));
  const bots = [
    { id: "bot-a", color: SHAPE, status: "running" },
    { id: "bot-b", color: "#FF781C", status: "running" },
  ];

  it("shows each working member of a group in turn, every 2 s", () => {
    render(<ActivityMark bots={bots} atBottom />);
    const shown = () =>
      [...container.querySelectorAll("[data-fill]")].map((node) => node.getAttribute("data-fill"));
    // Koala fork (19/11/2026): the color sits in the fur; the nose is dark for everyone.
    expect(shown()).toContain("#2A92FE");
    act(() => vi.advanceTimersByTime(2000));
    expect(shown()).toContain("#FF781C");
    expect(shown()).not.toContain("#2A92FE");
  });

  it("stays tappable for its reaction (the poke curves are tested in core)", () => {
    render(<ActivityMark bots={bots.slice(0, 1)} atBottom />);
    const tap = () => act(() => container.querySelector("button")?.click());
    for (const poke of AVATAR_POKES) {
      const before = motion.timings.length;
      tap();
      expect(motion.timings.slice(before)).toEqual([[1, AVATAR_POKE_SECONDS[poke] * 1000]]);
    }
    expect(container.querySelector("button")).not.toBeNull();
  });

  it("keeps the four Koala poses without a typing-dot morph", () => {
    render(<ActivityMark bots={[{ ...bots[0]!, composing: true }]} atBottom />);
    expect(container.querySelector("[data-fill]")).not.toBeNull();
    expect(motion.springs).not.toContainEqual([1, MORPH_SPRING]);
  });
});
