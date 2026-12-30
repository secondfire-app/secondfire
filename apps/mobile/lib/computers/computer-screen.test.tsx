// @vitest-environment ctrl-dom

import type { ComputerStatus } from "@secondfire/contracts";
import { COMPUTER_ALLOWANCE_USED_ERROR } from "@secondfire/contracts";
import type { Deferred } from "@secondfire/core/test-async";
import { deferred } from "@secondfire/core/test-async";
import type { ReactNode, Ref } from "react";
import { act, createElement, Fragment, useEffect, useImperativeHandle } from "react"; // SECONDFIRE: agent-desktop
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Computer from "../../app/computer";
import { enginePhoneCases } from "./secondfire-engine-cases"; // SECONDFIRE: freefall-engine
import { pilotTurnPhoneCases } from "./secondfire-pilot-turn-cases"; // SECONDFIRE: freefall-engine

const rpc = vi.hoisted(() => vi.fn());
const injectJavaScript = vi.hoisted(() => vi.fn()); // SECONDFIRE: agent-desktop
const textScale = vi.hoisted(() => ({ fontScale: 1 }));
const appState = vi.hoisted(() => ({ listeners: new Set<(state: string) => void>() }));
const foreground = vi.hoisted(() => ({ value: true }));
const folds = vi.hoisted(() => ({
  regions: [] as Array<{ x: number; y: number; width: number; height: number }>,
}));
const screens = vi.hoisted(() => ({
  mounts: 0,
  error: undefined as undefined | (() => void),
  // SECONDFIRE: agent-desktop
  httpError: undefined as undefined | ((event: { nativeEvent: { statusCode: number } }) => void),
  onMessage: undefined as
    | ((event: { nativeEvent: { data: string; url?: string } }) => void)
    | undefined,
  source: "",
  headers: undefined as Record<string, string> | undefined, // SECONDFIRE: freefall-engine
  mayOpen: undefined as undefined | ((to: { url: string }) => boolean), // SECONDFIRE: freefall-engine
  onLoadStart: undefined as ((event?: { nativeEvent: { url: string } }) => void) | undefined,
}));
const picker = vi.hoisted(() => ({
  mounts: 0,
  props: undefined as
    | { value?: string; disabled?: boolean; onChange: (mode: string) => void }
    | undefined,
}));

vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("../billing/store-billing", () => ({ useWebCheckout: () => true }));
vi.mock("react-native", () => {
  function MockView(props: {
    children?: ReactNode;
    style?: {
      flexDirection?: string;
      flex?: number;
      alignSelf?: string;
      color?: string;
      height?: number;
      paddingTop?: number;
    };
    keyboardShouldPersistTaps?: string;
  }) {
    return createElement(
      "div",
      {
        "data-color": props.style?.color,
        "data-direction": props.style?.flexDirection,
        "data-flex": props.style?.flex,
        "data-align-self": props.style?.alignSelf,
        "data-height": props.style?.height,
        "data-padding-top": props.style?.paddingTop,
        "data-persist-taps": props.keyboardShouldPersistTaps,
      },
      props.children,
    );
  }

  function MockPressable(props: {
    children?: ReactNode;
    onPress?: () => void;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    accessibilityState?: { busy?: boolean };
    disabled?: boolean;
  }) {
    return createElement(
      "button",
      {
        type: "button",
        role: props.accessibilityRole,
        "aria-label": props.accessibilityLabel,
        "aria-busy": props.accessibilityState?.busy,
        disabled: props.disabled,
        onClick: () => props.onPress?.(),
      },
      props.children,
    );
  }

  function MockModal(props: { children?: ReactNode; visible?: boolean }) {
    return props.visible ? createElement("section", null, props.children) : null;
  }

  return {
    Platform: { OS: "ios" },
    Alert: { alert: () => undefined }, // SECONDFIRE: freefall-engine
    ActivityIndicator: (props: { size?: string }) =>
      createElement("progress", { "data-size": props.size }),
    AppState: {
      addEventListener: (_type: string, listener: (state: string) => void) => {
        appState.listeners.add(listener);
        return { remove: () => appState.listeners.delete(listener) };
      },
    },
    Modal: MockModal,
    StyleSheet: { create: <T,>(styles: T) => styles },
    Pressable: MockPressable,
    ScrollView: MockView,
    Text: MockView,
    View: MockView,
    useWindowDimensions: () => ({ width: 393, height: 852, scale: 3, ...textScale }),
  };
});

vi.mock("../platform/app-foreground", () => ({
  useAppForeground: () => foreground.value,
}));
vi.mock("react-native-keyboard-controller", () => ({
  KeyboardAvoidingView: ({ children, enabled }: { children: ReactNode; enabled?: boolean }) =>
    createElement("div", { "data-avoids-keyboard": String(enabled ?? true) }, children),
}));
vi.mock("../../components/computers/computer-keyboard-bar", () => ({
  ComputerKeyboardBar: (props: { active: boolean }) =>
    createElement("div", { "data-keyboard-bar": true, "data-active": String(props.active) }),
}));

vi.mock("react-native-webview", () => {
  return {
    WebView: (props: {
      pointerEvents?: string; // SECONDFIRE: agent-desktop
      ref?: Ref<{ injectJavaScript: (script: string) => void }>;
      accessibilityElementsHidden?: boolean;
      importantForAccessibility?: string;
      onMessage?: (event: { nativeEvent: { data: string; url?: string } }) => void;
      onError?: () => void;
      // SECONDFIRE: agent-desktop
      onHttpError?: (event: { nativeEvent: { statusCode: number } }) => void;
      source?: { uri: string; headers?: Record<string, string> };
      onShouldStartLoadWithRequest?: (to: { url: string }) => boolean; // SECONDFIRE: freefall-engine
      onLoadStart?: (event?: { nativeEvent: { url: string } }) => void;
    }) => {
      useImperativeHandle(props.ref, () => ({ injectJavaScript }), []); // SECONDFIRE: agent-desktop
      screens.onMessage = props.onMessage;
      screens.error = props.onError;
      screens.httpError = props.onHttpError; // SECONDFIRE: agent-desktop
      screens.source = props.source?.uri ?? "";
      screens.headers = props.source?.headers; // SECONDFIRE: freefall-engine
      screens.mayOpen = props.onShouldStartLoadWithRequest; // SECONDFIRE: freefall-engine
      screens.onLoadStart = props.onLoadStart;
      useEffect(() => {
        screens.mounts += 1;
      }, []);
      return createElement("iframe", {
        title: "screen",
        "data-pointer-events": props.pointerEvents, // SECONDFIRE: agent-desktop
        "data-elements-hidden": String(Boolean(props.accessibilityElementsHidden)),
        "data-important": props.importantForAccessibility ?? "auto",
      });
    },
  };
});

vi.mock("react-native-safe-area-context", () => {
  const Passthrough = (props: { children?: ReactNode }) =>
    createElement(Fragment, null, props.children);
  return {
    initialWindowMetrics: null,
    SafeAreaProvider: Passthrough,
    SafeAreaView: Passthrough,
  };
});

const routeParams = vi.hoisted(() => ({ botId: "bot-1" }) as Record<string, string | undefined>);
const routerPush = vi.hoisted(() => vi.fn());
// SECONDFIRE: freefall-engine
const pilotChat = vi.hoisted(() => vi.fn());
vi.mock("./secondfire-pilot-chat", () => ({ usePilotChat: pilotChat }));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ ...routeParams, name: "Basil" }), // SECONDFIRE: freefall-engine
  useNavigation: () => ({ setOptions: () => undefined }),
  useRouter: () => ({ push: routerPush }),
}));

vi.mock("../layout/fold-regions", () => ({ useFoldRegions: () => folds.regions }));

vi.mock("../../components/native/native-symbol", () => ({ NativeSymbol: () => null })); // SECONDFIRE: freefall-engine
vi.mock("../../components/native/native-action-button", () => {
  return {
    NativeActionButton: (props: {
      label: string;
      onPress: () => void;
      fill?: boolean; // SECONDFIRE: agent-desktop
      prominence?: string;
      size?: string;
      disabled?: boolean;
    }) =>
      createElement(
        "button",
        {
          type: "button",
          "data-fill": props.fill, // SECONDFIRE: agent-desktop
          "data-prominence": props.prominence,
          "data-size": props.size,
          disabled: props.disabled,
          onClick: props.onPress,
        },
        props.label,
      ),
  };
});

vi.mock("../../components/native/glass-icon-button", () => {
  return {
    GlassIconButton: (props: { accessibilityLabel: string; onPress: () => void }) =>
      createElement("button", {
        type: "button",
        "aria-label": props.accessibilityLabel,
        onClick: props.onPress,
      }),
  };
});

vi.mock("../../components/computers/computer-mode-picker", () => {
  return {
    ComputerModePicker: (props: {
      value?: string;
      disabled?: boolean;
      onChange: (mode: string) => void;
    }) => {
      picker.props = props;
      useEffect(() => {
        picker.mounts += 1;
      }, []);
      return null;
    },
  };
});

const apiBase = vi.hoisted(() => ({ current: "https://api.example.test" }));
vi.mock("../api/api", () => ({ currentApiBase: () => apiBase.current, rpc }));

vi.mock("../native/native", () => ({
  useMobileTokens: () => ({
    background: "background",
    border: "border",
    card: "card",
    foreground: "foreground",
    muted: "muted",
    mutedForeground: "muted-foreground",
    primary: "primary",
    destructive: "destructive",
    success: "success",
  }),
}));

vi.mock("../native/native-controls", () => ({ iosAtLeast: () => false }));
vi.mock("../appearance/appearance", () => ({ mobileTokens: () => ({}) }));

const botWorking: ComputerStatus = {
  botId: "bot-1",
  mode: "team",
  kind: "docker",
  state: "running",
  controlHolder: "none",
  controlBotId: null,
  takeoverRequested: false,
  screenAvailable: true,
  screenWidth: 1280,
  screenHeight: 800,
  homeRevision: null,
  busyBotName: "Basil",
  canUpdate: false,
  terminalAvailable: false,
};

function respond(status: ComputerStatus, screenUrl = "https://screen.example.test/embed") {
  rpc.mockImplementation(async (method: string) => {
    if (method === "computer/status") return status;
    if (method === "computer/screenUrl") return { url: screenUrl };
    return {};
  });
}

function calls(method: string) {
  return rpc.mock.calls.filter(([called]) => called === method);
}

describe("computer screen", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  beforeEach(() => {
    rpc.mockReset();
    injectJavaScript.mockClear(); // SECONDFIRE: agent-desktop
    routeParams.botId = "bot-1";
    textScale.fontScale = 1;
    picker.mounts = 0;
    picker.props = undefined;
    appState.listeners.clear();
    foreground.value = true;
    folds.regions = [];
    screens.mounts = 0;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
    root = undefined;
    container = undefined;
    vi.unstubAllGlobals();
  });

  async function settle() {
    await act(async () => {
      for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    });
  }

  async function render() {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => {
      root?.render(<Computer />);
    });
    await settle();
    return container;
  }

  function preview(view: HTMLElement) {
    const element = view.querySelector<HTMLButtonElement>('[aria-label="Open computer"]');
    if (!element) throw new Error("missing preview");
    return element;
  }

  function takeControlButtons(view: HTMLElement) {
    return Array.from(view.querySelectorAll("button")).filter(
      (button) => button.textContent === "Take control",
    );
  }

  // SECONDFIRE: agent-desktop
  it.each(["status", "screenUrl"])(
    "keeps an RPC refusal for %s out of the WebView",
    async (read) => {
      respond(botWorking);
      const original = rpc.getMockImplementation()!;
      const denial = "This action is not available on this address.";
      rpc.mockImplementation(async (method: string, ...args: unknown[]) => {
        if (method === `computer/${read}`) throw Object.assign(new Error(denial), { status: 403 });
        return original(method, ...args);
      });
      const view = await render();
      expect(view.textContent).toContain(denial);
      expect(view.textContent).not.toContain("Could not load the desktop.");
      expect(view.textContent).not.toContain("Reconnect");
      expect(view.querySelector("iframe")).toBeNull();
      expect(calls("computer/boot")).toHaveLength(0);
    },
  );

  // SECONDFIRE: agent-desktop
  it("renews a connected preview twice and closes it when renewal is refused", async () => {
    vi.useFakeTimers();
    try {
      const lifetime = 60 * 60_000;
      let expires = Date.now() + lifetime;
      const url = () =>
        `https://screen.example.test/novnc/session/view/${expires}.ticket/embed.html`;
      let response = { url: url() };
      let denyRenewal = false;
      respond(botWorking);
      const original = rpc.getMockImplementation()!;
      rpc.mockImplementation(async (method: string, ...args: unknown[]) => {
        if (method !== "computer/screenUrl") return original(method, ...args);
        if (denyRenewal)
          throw Object.assign(new Error("This action is not available on this address."), {
            status: 403,
          });
        return response;
      });
      const view = await render();
      const connect = async () => {
        expect(screens.source).toBe(response.url);
        await act(async () => {
          screens.onLoadStart?.({ nativeEvent: { url: response.url } });
          screens.onMessage?.({
            nativeEvent: { data: '{"rakazoScreen":"connected"}', url: response.url },
          });
        });
        expect(view.textContent).not.toContain("Reconnect");
      };
      await connect();
      for (let index = 0; index < 2; index++) {
        vi.setSystemTime(expires - 10 * 60_000);
        expires = Date.now() + lifetime;
        response = { url: url() };
        await act(async () => vi.advanceTimersByTimeAsync(2000));
        await connect();
      }
      vi.setSystemTime(expires - 10 * 60_000);
      denyRenewal = true;
      await act(async () => vi.advanceTimersByTimeAsync(2000));
      expect(view.querySelector("iframe")).toBeNull();
      expect(view.textContent).toContain("This action is not available on this address.");
      expect(view.textContent).not.toContain("Reconnect");
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers Reconnect when the full-window page fails to load", async () => {
    respond(botWorking);
    const view = await render();
    await act(async () => preview(view).click());
    await settle();
    expect(view.querySelector("section iframe")).not.toBeNull();
    expect(screens.error).toBeTypeOf("function");
    act(() => screens.error?.());
    const window = view.querySelector("section");
    expect(window?.textContent).toContain("Could not load the desktop.");
    expect(window?.textContent).toContain("Reconnect");
  });

  // SECONDFIRE: agent-desktop
  it("loads a fresh link by itself after busy renewals left a revoked page refused", async () => {
    vi.useFakeTimers();
    try {
      const expiresAt = Date.now() + 60 * 60_000;
      let token = 0;
      let busy = 0;
      respond(botWorking);
      const original = rpc.getMockImplementation()!;
      rpc.mockImplementation(async (method: string, ...args: unknown[]) => {
        if (method !== "computer/screenUrl") return original(method, ...args);
        if (busy > 0) {
          busy -= 1;
          throw Object.assign(new Error("busy"), { status: 409, retryAfterMs: 5_000 });
        }
        token += 1;
        return {
          url: `https://screen.example.test/novnc/session/view/${expiresAt}.t${token}/embed.html`,
        };
      });
      // The proxy refuses the revoked link's probe.
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ status: 403, url: "", redirected: false, type: "basic" })),
      );
      const view = await render();
      const report = (state: string) =>
        act(() =>
          screens.onMessage?.({
            nativeEvent: { data: JSON.stringify({ rakazoScreen: state }), url: screens.source },
          }),
        );
      await act(async () => screens.onLoadStart?.({ nativeEvent: { url: screens.source } }));
      await report("connected");
      // The last link handed out before renewal turned busy.
      const revoked = `https://screen.example.test/novnc/session/view/${expiresAt}.t${token}/embed.html`;
      const boots = calls("computer/boot").length;
      // Renewal is busy twice, then the link is revoked and the page drops.
      busy = 2;
      await report("disconnected");
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      await settle();
      // The reconnect could only reload the revoked link, and the proxy refuses it.
      expect(screens.source).toBe(revoked);
      await act(async () => screens.httpError?.({ nativeEvent: { statusCode: 403 } }));
      expect(view.textContent).toContain("Could not load the desktop.");
      for (let second = 0; second < 20; second += 1) {
        await act(async () => vi.advanceTimersByTimeAsync(1_000));
        await settle();
      }
      expect(busy).toBe(0);
      expect(view.querySelector("iframe")).not.toBeNull();
      expect(screens.source).not.toBe(revoked);
      expect(screens.source).toContain(`.t${token}/`);
      expect(view.textContent).not.toContain("Could not load the desktop.");
      expect(view.textContent).not.toContain("Reconnect");
      expect(calls("computer/boot")).toHaveLength(boots);
      expect(calls("computer/takeover")).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps an unreachable screen's error while later reads rotate its token", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    respond(botWorking);
    const original = rpc.getMockImplementation()!;
    const expiresAt = Date.now() + 60 * 60_000;
    let token = 0;
    rpc.mockImplementation(async (method: string, ...args: unknown[]) => {
      if (method !== "computer/screenUrl") return original(method, ...args);
      token += 1;
      return { url: `http://127.0.0.1:5180/novnc/session/view/${expiresAt}.t${token}/embed.html` };
    });
    const view = await render();
    act(() => screens.error?.());
    expect(view.textContent).toContain("Could not load the desktop.");
    const mounted = screens.mounts;
    const reads = calls("computer/screenUrl").length;
    for (let poll = 0; poll < 5; poll += 1) {
      await act(async () => vi.advanceTimersByTimeAsync(2_000));
      await settle();
    }
    // The failed URL is read again once, and that fresh token alone does not reload the page.
    expect(calls("computer/screenUrl").length).toBe(reads + 1);
    expect(screens.mounts).toBe(mounted);
    expect(view.textContent).toContain("Could not load the desktop.");
    expect(view.textContent).toContain("Reconnect");
    vi.useRealTimers();
  });

  it("shows a fixed screen failure when the page stalls", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    respond(botWorking);
    const original = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (method: string, ...args: unknown[]) =>
      method === "computer/screenUrl"
        ? { url: "https://screen.example.test/novnc/session/view/1.first/vnc.html" }
        : original(method, ...args),
    );
    const view = await render();
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(view.textContent).toContain("Could not connect to the computer screen");
    expect(view.textContent).toContain("Reconnect");
    vi.useRealTimers();
  });

  it("keeps an Android sandboxed screen connected past the state-report deadline", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const screen = "https://screen.example.test/novnc/session/view/1.t/vnc.html";
    respond(botWorking, screen);
    const view = await render();
    await act(async () => {
      screens.onLoadStart?.({ nativeEvent: { url: screen } });
      screens.onMessage?.({
        nativeEvent: { url: "null", data: '{"rakazoScreen":"connected"}' },
      });
    });
    await act(async () => vi.advanceTimersByTimeAsync(16_000));
    expect(view.querySelector("iframe")).not.toBeNull();
    expect(view.textContent).not.toContain("Could not connect to the computer screen");
    expect(view.textContent).not.toContain("Reconnect");
    vi.useRealTimers();
  });

  it("rejects opaque state reports after navigating away from the authorized screen", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    respond(botWorking, "https://screen.example.test/novnc/session/view/1.t/vnc.html");
    const view = await render();
    await act(async () => {
      screens.onLoadStart?.({ nativeEvent: { url: "https://elsewhere.example.test/" } });
      screens.onMessage?.({
        nativeEvent: { url: "null", data: '{"rakazoScreen":"connected"}' },
      });
    });
    await act(async () => vi.advanceTimersByTimeAsync(16_000));
    expect(view.textContent).toContain("Could not connect to the computer screen");
    vi.useRealTimers();
  });

  it("does not rearm a connected retained page on token rotation", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    respond(botWorking);
    const original = rpc.getMockImplementation()!;
    let token = "first";
    rpc.mockImplementation(async (method: string, ...args: unknown[]) =>
      method === "computer/screenUrl"
        ? { url: "https://screen.example.test/novnc/session/view/1." + token + "/vnc.html" }
        : original(method, ...args),
    );
    const view = await render();
    act(() =>
      screens.onMessage?.({
        nativeEvent: { data: JSON.stringify({ rakazoScreen: "connected" }), url: screens.source },
      }),
    );
    token = "second";
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    await settle();
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(view.textContent).not.toContain("Could not connect to the computer screen");
    expect(view.textContent).not.toContain("Reconnect");
    vi.useRealTimers();
  });

  it("does not offer screen retry for a release error", async () => {
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    const original = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (method: string, ...args: unknown[]) => {
      if (method === "computer/release") throw new Error("unavailable");
      return original(method, ...args);
    });
    const view = await render();
    const release = Array.from(view.querySelectorAll("button")).find(
      (button) => button.textContent === "Hand back control",
    );
    expect(release).toBeDefined();
    await act(async () => release?.click());
    await settle();
    expect(view.textContent).toContain("Could not continue");
    expect(view.textContent).not.toContain("Reconnect");
  });

  it("shows a fixed reason for a failed report and retries a healthy screen", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    respond(botWorking);
    const view = await render();
    const report = (data: Record<string, string>) =>
      act(() =>
        screens.onMessage?.({ nativeEvent: { data: JSON.stringify(data), url: screens.source } }),
      );
    expect(view.textContent).not.toContain("Could not connect to the computer screen");
    expect(screens.onMessage).toBeTypeOf("function");
    report({ rakazoScreen: "failed" });
    expect(view.textContent).toContain("Could not connect to the computer screen");
    const mounted = screens.mounts;
    const retry = Array.from(view.querySelectorAll("button")).find(
      (button) => button.textContent === "Reconnect",
    );
    expect(retry).toBeDefined();
    await act(async () => retry?.click());
    await settle();
    expect(screens.mounts).toBeGreaterThan(mounted);
    report({ rakazoScreen: "connected" });
    expect(view.textContent).not.toContain("Could not connect to the computer screen");
    // A drop reconnects by itself. A dying page's further terminal reports are more words for
    // the same drop: they don't spend tries. Only loads that come back without connecting do.
    const load = () => act(() => screens.onLoadStart?.());
    report({ rakazoScreen: "disconnected" });
    expect(view.textContent).not.toContain("The screen connection closed.");
    report({ rakazoScreen: "failed" });
    expect(view.textContent).not.toContain("Could not connect to the computer screen");
    report({ rakazoScreen: "failed" });
    expect(view.textContent).not.toContain("Could not connect to the computer screen");
    for (let reload = 0; reload < 3; reload += 1) {
      await load();
      report({ rakazoScreen: "failed" });
      if (reload < 2) {
        expect(view.textContent).not.toContain("Could not connect to the computer screen");
      }
    }
    expect(view.textContent).toContain("Could not connect to the computer screen");
    // A pressed Retry starts the screen over: its next flash connection still reconnects
    // with the whole budget rather than showing the error at once.
    const retryAgain = Array.from(view.querySelectorAll("button")).find(
      (button) => button.textContent === "Reconnect",
    );
    expect(retryAgain).toBeDefined();
    await act(async () => retryAgain?.click());
    await settle();
    await load();
    report({ rakazoScreen: "connected" });
    report({ rakazoScreen: "disconnected" });
    expect(view.textContent).not.toContain("The screen connection closed.");
    vi.useRealTimers();
  });

  it("gives a switched-to bot a fresh reconnect budget", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const bot2Working = { ...botWorking, botId: "bot-2" };
    rpc.mockImplementation(async (method: string, args?: { botId?: string }) => {
      const status = args?.botId === "bot-2" ? bot2Working : botWorking;
      if (method === "computer/status") return status;
      if (method === "computer/screenUrl") return { url: "https://screen.example.test/embed" };
      return {};
    });
    const view = await render();
    const report = (data: Record<string, string>) =>
      act(() =>
        screens.onMessage?.({ nativeEvent: { data: JSON.stringify(data), url: screens.source } }),
      );
    const load = () => act(() => screens.onLoadStart?.());
    // Exhaust this bot's screen: flash connections and failed reloads reach the error.
    await load();
    await report({ rakazoScreen: "connected" });
    await report({ rakazoScreen: "disconnected" });
    for (let reload = 0; reload < 3; reload += 1) {
      await load();
      await report({ rakazoScreen: "failed" });
    }
    expect(view.textContent).toContain("Could not connect to the computer screen");
    // Another bot's screen starts with its own budget: its first flash connection
    // reconnects instead of inheriting the exhausted one.
    routeParams.botId = "bot-2";
    await act(async () => {
      root?.render(<Computer />);
    });
    await settle();
    await load();
    await report({ rakazoScreen: "connected" });
    await report({ rakazoScreen: "disconnected" });
    expect(view.textContent).not.toContain("The screen connection closed.");
    vi.useRealTimers();
  });

  it("opens the full window from the preview without taking control from the bot", async () => {
    respond(botWorking);
    const view = await render();
    expect(view.querySelector("section")).toBeNull();

    expect(view.querySelector("iframe")?.dataset.pointerEvents).toBe("none");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // SECONDFIRE: agent-desktop
    await act(async () => preview(view).click());
    await settle();

    const fullWindow = view.querySelector("section");
    expect(fullWindow?.querySelector('[aria-label="Close computer"]')).not.toBeNull();
    expect(calls("computer/takeover")).toEqual([]);
    expect(view.querySelector("[data-keyboard-bar]")).toBeNull();
    const screens = view.querySelectorAll("iframe");
    expect(screens).toHaveLength(1);
    expect(fullWindow?.contains(screens[0] ?? null)).toBe(true);
    expect(screens[0]?.getAttribute("data-elements-hidden")).toBe("true");
    expect(screens[0]?.getAttribute("data-important")).toBe("no-hide-descendants");
    const buttons = takeControlButtons(view);
    expect(buttons).toHaveLength(2);
    // SECONDFIRE: agent-desktop
    expect(buttons[0]?.dataset.prominence).toBe("secondary");

    const headerTakeControl = buttons.find((button) => fullWindow?.contains(button));
    // SECONDFIRE: agent-desktop
    expect(headerTakeControl?.dataset.prominence).toBe("primary");
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    vi.useRealTimers();
    expect(headerTakeControl?.dataset.prominence).toBe("secondary");
    const surface = fullWindow?.querySelector<HTMLButtonElement>(
      '[aria-label="Bot screen preview"]',
    );
    expect(surface).toBeTruthy();
    // SECONDFIRE: agent-desktop
    expect(screens[0]?.dataset.pointerEvents).toBe("none");
    const callsBefore = rpc.mock.calls.length;
    await act(async () => surface?.click());
    expect(rpc.mock.calls).toHaveLength(callsBefore); // SECONDFIRE: agent-desktop
    expect(injectJavaScript).not.toHaveBeenCalled();
    expect(calls("computer/takeover")).toEqual([]);
    expect(headerTakeControl?.dataset.prominence).toBe("primary");
    expect(view.querySelector("[data-keyboard-bar]")).toBeNull();
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    await act(async () => headerTakeControl?.click());
    await settle();

    expect(calls("computer/takeover")).toEqual([["computer/takeover", { botId: "bot-1" }]]);
    expect(fullWindow?.querySelector("iframe")?.dataset.pointerEvents).toBe("auto"); // SECONDFIRE: agent-desktop
    expect(injectJavaScript).toHaveBeenCalled();
    expect(fullWindow?.querySelector("iframe")?.getAttribute("data-elements-hidden")).toBe("false");
    expect(fullWindow?.querySelector("iframe")?.getAttribute("data-important")).toBe("auto");
    expect(fullWindow?.querySelector("[data-keyboard-bar]")).not.toBeNull();
  });

  it("wakes a sleeping computer from the preview without taking control", async () => {
    respond({ ...botWorking, state: "suspended", busyBotName: null });
    const view = await render();
    expect(calls("computer/boot")).toEqual([]);

    await act(async () => preview(view).click());
    await settle();

    expect(calls("computer/boot")).toHaveLength(1);
    expect(calls("computer/takeover")).toEqual([]);
    expect(view.querySelector("[data-keyboard-bar]")).toBeNull();
  });

  it("takes control only from the Take control button", async () => {
    respond(botWorking);
    const view = await render();

    await act(async () => takeControlButtons(view)[0]?.click());
    await settle();

    expect(calls("computer/takeover")).toEqual([["computer/takeover", { botId: "bot-1" }]]);
  });

  function statusLabel(view: HTMLElement) {
    const label = Array.from(view.querySelectorAll("div")).find(
      (element) => element.textContent === "Basil is using it" && !element.querySelector("div"),
    );
    if (!label) throw new Error("missing status label");
    return label;
  }

  it("keeps the status beside Take control at standard text sizes", async () => {
    respond(botWorking);
    const view = await render();

    expect(statusLabel(view).parentElement?.dataset.direction).toBe("row");
    expect(statusLabel(view).dataset.flex).toBe("1");
    expect(statusLabel(view).dataset.alignSelf).toBeUndefined();
    expect(takeControlButtons(view)[0]?.dataset.fill).toBe("false"); // SECONDFIRE: agent-desktop
  });

  it("puts Take control under the status once text reaches its largest size", async () => {
    // Text stops growing at xxxLarge but the native button doesn't: at AX5 it took the row and
    // the label wrapped one letter per line.
    textScale.fontScale = 1.353;
    respond(botWorking);
    const view = await render();

    const row = statusLabel(view).parentElement;
    expect(row?.dataset.direction).toBe("column");
    expect(statusLabel(view).dataset.flex).toBeUndefined();
    expect(statusLabel(view).dataset.alignSelf).toBe("stretch");
    expect(row?.lastElementChild?.textContent).toBe("Take control");
    expect(takeControlButtons(view)[0]?.dataset.fill).toBe("true"); // SECONDFIRE: agent-desktop
  });

  it("remounts the mode picker when the status row restacks, without side effects", async () => {
    respond(botWorking);
    const pendingSwitch = new Promise(() => undefined);
    const status = rpc.getMockImplementation()!;
    rpc.mockImplementation((method: string, ...rest: unknown[]) =>
      method === "bots/setComputer" ? pendingSwitch : status(method, ...rest),
    );
    const view = await render();
    expect(picker.mounts).toBe(1);

    await act(async () => picker.props?.onChange("dedicated"));
    await settle();
    expect(picker.props).toMatchObject({ value: "team", disabled: true });
    const callsBefore = rpc.mock.calls.length;

    // The native picker keeps a stale height when the row above restacks.
    textScale.fontScale = 1.353;
    act(() => {
      root?.render(<Computer />);
    });
    await settle();

    expect(statusLabel(view).parentElement?.dataset.direction).toBe("column");
    expect(picker.mounts).toBe(2);
    expect(picker.props).toMatchObject({ value: "team", disabled: true });
    expect(rpc.mock.calls.length).toBe(callsBefore);
    expect(calls("bots/setComputer")).toHaveLength(1);
  });

  it("names the preview as a button", async () => {
    respond(botWorking);
    const view = await render();

    expect(preview(view).getAttribute("role")).toBe("button");
  });

  it("keeps the view-only screen out of the accessibility tree", async () => {
    respond(botWorking);
    const view = await render();

    const screen = view.querySelector("iframe");
    expect(screen?.getAttribute("data-elements-hidden")).toBe("true");
    expect(screen?.getAttribute("data-important")).toBe("no-hide-descendants");
  });

  async function setForeground(value: boolean) {
    foreground.value = value;
    act(() => root?.render(<Computer />));
    await settle();
  }

  it.each([false, true])(
    "unmounts the screen in the background and mounts fresh on return (full window: %s)",
    async (fullWindow) => {
      respond(botWorking);
      const view = await render();
      if (fullWindow) {
        await act(async () => preview(view).click());
        await settle();
      }
      expect(view.querySelectorAll("iframe")).toHaveLength(1);
      const mounted = screens.mounts;

      await setForeground(false);
      expect(view.querySelector("iframe")).toBeNull();
      expect(screens.mounts).toBe(mounted);

      await setForeground(true);
      expect(view.querySelectorAll("iframe")).toHaveLength(1);
      expect(screens.mounts).toBe(mounted + 1);
      expect(Boolean(view.querySelector("section iframe"))).toBe(fullWindow);
    },
  );

  it("stops heartbeats in the background and resumes them on return", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      respond(botWorking);
      await render();
      expect(calls("computer/heartbeat")).toHaveLength(1);
      await act(async () => vi.advanceTimersByTime(60_000));
      expect(calls("computer/heartbeat")).toHaveLength(2);

      await setForeground(false);
      await act(async () => vi.advanceTimersByTime(120_000));
      expect(calls("computer/heartbeat")).toHaveLength(2);

      await setForeground(true);
      expect(calls("computer/heartbeat")).toHaveLength(3);
      await act(async () => vi.advanceTimersByTime(60_000));
      expect(calls("computer/heartbeat")).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the screen accessible in the full window while the user has control", async () => {
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    const view = await render();

    await act(async () => preview(view).click());
    await settle();

    const screens = view.querySelectorAll("iframe");
    expect(screens).toHaveLength(1);
    expect(screens[0]?.getAttribute("data-elements-hidden")).toBe("false");
    expect(screens[0]?.getAttribute("data-important")).toBe("auto");
  });

  it("keeps the desktop above a tabletop fold and the keys below it", async () => {
    folds.regions = [{ x: 0, y: 416, width: 393, height: 20 }];
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    const view = await render();
    await act(async () => preview(view).click());
    await settle();

    const fullWindow = view.querySelector("section");
    expect(
      fullWindow?.querySelector("[data-avoids-keyboard]")?.getAttribute("data-avoids-keyboard"),
    ).toBe("false");
    const lowerHalf = fullWindow?.querySelector('[data-height="436"]');
    expect(lowerHalf?.getAttribute("data-padding-top")).toBe("20");
    expect(lowerHalf?.contains(view.querySelector("[data-keyboard-bar]"))).toBe(true);
    expect(lowerHalf?.querySelector('[data-avoids-keyboard="true"]')).not.toBeNull();
    expect(lowerHalf?.contains(fullWindow?.querySelector("iframe") ?? null)).toBe(false);
  });

  it("keeps the keys under the desktop when flat or only viewing", async () => {
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    const flat = await render();
    await act(async () => preview(flat).click());
    await settle();
    expect(
      flat.querySelector("section [data-avoids-keyboard]")?.getAttribute("data-avoids-keyboard"),
    ).toBe("true");
    expect(flat.querySelector("section [data-height]")).toBeNull();
    act(() => root?.unmount());
    container?.remove();

    folds.regions = [{ x: 0, y: 416, width: 393, height: 20 }];
    respond(botWorking);
    const viewing = await render();
    await act(async () => preview(viewing).click());
    await settle();
    expect(viewing.querySelector("section [data-height]")).toBeNull();
    expect(viewing.querySelector("[data-keyboard-bar]")).toBeNull();
  });

  it("lets the full window's buttons take a tap while the computer keyboard is up", async () => {
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    const view = await render();
    await act(async () => preview(view).click());
    await settle();

    const close = view.querySelector('section [aria-label="Close computer"]');
    const scroll = close?.closest("[data-persist-taps]");
    expect(scroll?.getAttribute("data-persist-taps")).toBe("always");
    expect(scroll?.contains(view.querySelector("[data-keyboard-bar]"))).toBe(true);
  });

  it("closes the keyboard as soon as Hand back is tapped, even if the release fails", async () => {
    const held = { ...botWorking, controlHolder: "user" as const, controlBotId: "bot-1" };
    respond({ ...held, busyBotName: null });
    let fail!: Deferred<never>;
    const base = rpc.getMockImplementation();
    rpc.mockImplementation((method: string, ...rest: unknown[]) => {
      if (method !== "computer/release") return base?.(method, ...rest);
      fail = deferred<never>();
      return fail.promise;
    });
    const view = await render();
    await act(async () => preview(view).click());
    await settle();

    const fullWindow = view.querySelector("section");
    const bar = () => fullWindow?.querySelector<HTMLElement>("[data-keyboard-bar]");
    expect(bar()?.dataset.active).toBe("true");
    const release = Array.from(fullWindow?.querySelectorAll("button") ?? []).find(
      (button) => button.textContent === "Hand back control",
    );
    await act(async () => release?.click());
    expect(calls("computer/release")).toHaveLength(1);
    expect(bar()?.dataset.active).toBe("false");

    await act(async () => fail.reject(new Error("offline")));
    await settle();
    expect(bar()?.dataset.active).toBe("true");
  });

  it("sends one release when Hand back is tapped again before it finishes", async () => {
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    const base = rpc.getMockImplementation();
    rpc.mockImplementation((method: string, ...rest: unknown[]) =>
      method === "computer/release" ? deferred<never>().promise : base?.(method, ...rest),
    );
    const view = await render();
    const release = () =>
      Array.from(view.querySelectorAll("button")).find(
        (button) => button.textContent === "Hand back control",
      );

    await act(async () => release()?.click());
    await act(async () => release()?.click());

    expect(calls("computer/release")).toHaveLength(1);
  });

  /** Control this screen takes with Take control; the server's status names its lease. */
  function respondTakingControl() {
    let held = false;
    rpc.mockImplementation(async (method: string) => {
      if (method === "computer/takeover") {
        held = true;
        return { leaseId: "lease-1", expiresAt: new Date().toISOString() };
      }
      if (method === "computer/status") {
        return held
          ? {
              ...botWorking,
              controlHolder: "user",
              controlBotId: "bot-1",
              controlLeaseId: "lease-1",
              busyBotName: null,
            }
          : { ...botWorking, busyBotName: null };
      }
      if (method === "computer/screenUrl") return { url: "https://screen.example.test/embed" };
      return {};
    });
  }

  async function takeControl(view: HTMLElement) {
    await act(async () => takeControlButtons(view)[0]?.click());
    await settle();
  }

  it("hands its lease back when the full window closes, and checks in often while holding it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      respondTakingControl();
      const view = await render();
      await takeControl(view);
      const beats = calls("computer/heartbeat").length;
      await act(async () => vi.advanceTimersByTime(15_000));
      expect(calls("computer/heartbeat").length).toBeGreaterThan(beats);
      expect(calls("computer/release")).toHaveLength(0);

      await act(async () =>
        view.querySelector<HTMLButtonElement>('[aria-label="Close computer"]')?.click(),
      );
      await settle();
      expect(calls("computer/release")).toEqual([
        ["computer/release", { botId: "bot-1", leaseId: "lease-1" }],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands its lease back when the computer screen goes away while open", async () => {
    respondTakingControl();
    const view = await render();
    await takeControl(view);
    act(() => root?.unmount());
    root = undefined;
    expect(calls("computer/release")).toEqual([
      ["computer/release", { botId: "bot-1", leaseId: "lease-1" }],
    ]);
  });

  it("hands back whatever control it holds when Hand back is pressed", async () => {
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    const view = await render();
    await act(async () => preview(view).click());
    await settle();
    const handBack = Array.from(
      view.querySelector("section")?.querySelectorAll("button") ?? [],
    ).find((button) => button.textContent === "Hand back control");
    await act(async () => handBack?.click());
    await settle();
    expect(calls("computer/release")[0]).toEqual(["computer/release", { botId: "bot-1" }]);
  });

  it("loads the screen again when the app returns from the background", async () => {
    respond({ ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null });
    const view = await render();
    await act(async () => preview(view).click());
    await settle();
    const opened = screens.mounts;

    const emit = async (state: string) => {
      await act(async () => {
        for (const listener of appState.listeners) listener(state);
      });
      await settle();
    };
    await emit("inactive");
    await emit("active");
    expect(screens.mounts).toBe(opened);

    await emit("background");
    await emit("active");
    expect(screens.mounts).toBe(opened + 1);
    expect(view.querySelector("section iframe")?.getAttribute("data-elements-hidden")).toBe(
      "false",
    );
  });
  describe("when a connected screen drops", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    // A screen through the web server's proxy, which answers the status-only probe.
    async function openScreen(
      screenUrl = "https://api.example.test/novnc/session/control/1.t/vnc.html",
    ) {
      respond(
        { ...botWorking, controlHolder: "user", controlBotId: "bot-1", busyBotName: null },
        screenUrl,
      );
      const view = await render();
      await act(async () => preview(view).click());
      await settle();
      return view;
    }
    async function post(data: string, url = screens.source) {
      await act(async () => screens.onMessage?.({ nativeEvent: { data, url } }));
      await settle();
    }
    async function load() {
      await act(async () => screens.onLoadStart?.());
    }
    const wait = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });

    it("loads the screen again by itself, a second after the drop", async () => {
      const fetchStub = vi.fn(async () => ({ status: 200 }) as Response);
      vi.stubGlobal("fetch", fetchStub);
      await openScreen();
      await load();
      await post('{"rakazoScreen":"connected"}');
      const opened = screens.mounts;
      await post('{"rakazoScreen":"disconnected"}');
      expect(screens.mounts).toBe(opened);
      await wait(1100);
      await settle();
      expect(screens.mounts).toBe(opened + 1);
      expect(fetchStub).toHaveBeenCalledTimes(1);
      // It asks the server's status-only probe, never the computer's page itself.
      expect(String((fetchStub.mock.calls[0] as unknown[])[0])).toContain("rakazo_probe=1");

      // A second drop of a connection that only flashed up reconnects too, waiting twice
      // as long this time.
      await load();
      await post('{"rakazoScreen":"connected"}');
      await post('{"rakazoScreen":"disconnected"}');
      await wait(1100);
      await settle();
      expect(screens.mounts).toBe(opened + 1);
      await wait(1100);
      await settle();
      expect(screens.mounts).toBe(opened + 2);
    });

    it("keeps one reconnect while its reload is still on its way", async () => {
      const fetchStub = vi.fn(async () => ({ status: 200 }) as Response);
      vi.stubGlobal("fetch", fetchStub);
      await openScreen();
      await load();
      await post('{"rakazoScreen":"connected"}');
      const opened = screens.mounts;
      // The reconnect's refresh answers slowly; the dying page reports the same drop again
      // while that one reload is still loading.
      const original = rpc.getMockImplementation()!;
      let hangNext: ((resolve: () => void) => void) | undefined;
      let release: (() => void) | undefined;
      rpc.mockImplementation(async (method: string, ...args: unknown[]) => {
        if (method === "computer/screenUrl" && hangNext) {
          const hang = hangNext;
          hangNext = undefined;
          await new Promise<void>((resolve) => hang(resolve));
        }
        return original(method, ...args);
      });
      hangNext = (resolve) => {
        release = resolve;
      };
      await post('{"rakazoScreen":"disconnected"}');
      await wait(1100);
      await settle();
      expect(screens.mounts).toBe(opened);
      await post('{"rakazoScreen":"failed"}');
      await act(async () => release?.());
      await settle();
      expect(screens.mounts).toBe(opened + 1);
      // The repeated report must not have started a second reload.
      await wait(1100);
      await settle();
      expect(screens.mounts).toBe(opened + 1);
    });

    it("waits for a screen the API can't check yet before loading it again", async () => {
      const statuses = [503, 503, 200];
      const fetchStub = vi.fn(async () => ({ status: statuses.shift() ?? 200 }) as Response);
      vi.stubGlobal("fetch", fetchStub);
      await openScreen();
      await load();
      await post('{"rakazoScreen":"connected"}');
      const opened = screens.mounts;
      await post('{"rakazoScreen":"disconnected"}');
      await wait(2200);
      await settle();
      // Still waiting: two unavailable answers, no reload yet.
      expect(screens.mounts).toBe(opened);
      await wait(1100);
      await settle();
      expect(fetchStub).toHaveBeenCalledTimes(3);
      expect(screens.mounts).toBe(opened + 1);
    });

    it("stops waiting when the screen is closed", async () => {
      const fetchStub = vi.fn(async () => ({ status: 503 }) as Response);
      vi.stubGlobal("fetch", fetchStub);
      const view = await openScreen();
      await load();
      await post('{"rakazoScreen":"connected"}');
      await post('{"rakazoScreen":"disconnected"}');
      await wait(1100);
      await settle();
      const asked = fetchStub.mock.calls.length;
      await act(async () =>
        view.querySelector<HTMLButtonElement>('[aria-label="Close computer"]')?.click(),
      );
      await settle();
      await wait(2200);
      expect(fetchStub.mock.calls.length).toBeLessThanOrEqual(asked + 1);
    });

    it("probes a screen the web server serves on another port than the API", async () => {
      // The default setup: the app talks to the API on :3100, and screens are sealed for the
      // web server on :5173.
      apiBase.current = "http://192.168.1.10:3100";
      try {
        const fetchStub = vi.fn(async () => ({ status: 204 }) as Response);
        vi.stubGlobal("fetch", fetchStub);
        await openScreen("http://192.168.1.10:5173/novnc/session/control/1.t/vnc.html");
        await load();
        await post('{"rakazoScreen":"connected"}');
        const opened = screens.mounts;
        await post('{"rakazoScreen":"disconnected"}');
        await wait(1100);
        await settle();
        expect(String((fetchStub.mock.calls[0] as unknown[])[0])).toBe(
          "http://192.168.1.10:5173/novnc/session/control/1.t/vnc.html?rakazo_probe=1",
        );
        expect(screens.mounts).toBe(opened + 1);
      } finally {
        apiBase.current = "https://api.example.test";
      }
    });

    it("loads a screen outside the proxy again without probing it", async () => {
      const fetchStub = vi.fn(async () => ({ status: 200 }) as Response);
      vi.stubGlobal("fetch", fetchStub);
      await openScreen("https://screen.example.test/embed");
      await load();
      await post('{"rakazoScreen":"connected"}');
      const opened = screens.mounts;
      await post('{"rakazoScreen":"disconnected"}');
      await wait(1100);
      await settle();
      expect(screens.mounts).toBe(opened + 1);
      expect(fetchStub).not.toHaveBeenCalled();
    });

    // SECONDFIRE: freefall-engine
    it("shows the key of a screen in every window, also after one that loads its page by itself", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ status: 204 }) as Response),
      );
      // A link that is not about to end, so nothing but a drop asks for the next one.
      const ends = Date.now() + 60 * 60_000;
      const link = (count: number) =>
        `https://api.example.test/novnc/session/view/${ends}.link-${count}/embed.html`;
      const view = await openScreen(link(1));
      expect(screens.headers).toBeUndefined();
      const answered = rpc.getMockImplementation()!;
      let count = 1;
      rpc.mockImplementation(async (method: string, ...rest: unknown[]) => {
        if (method !== "computer/screenUrl") return answered(method, ...rest);
        count += 1;
        return { url: link(count), key: `key-${count}` };
      });
      const shows = () => {
        const [, one] = /link-(\d+)/.exec(screens.source)!;
        expect(screens.headers).toEqual({ "x-secondfire-screen-key": `key-${one}` });
        const to = [screens.source, "https://elsewhere.example.test/"];
        expect(to.map((url) => screens.mayOpen?.({ url }))).toEqual([true, false]);
        expect(screens.source).not.toContain("key-");
        expect(view.innerHTML).not.toContain("key-");
      };
      await load();
      await post('{"rakazoScreen":"connected"}');
      await post('{"rakazoScreen":"disconnected"}');
      await wait(1100);
      await settle();
      shows();
      const opened = screens.mounts;
      await load();
      await post('{"rakazoScreen":"connected"}');
      expect(screens.mounts).toBe(opened);
      // The window loads it again, and the header may be gone.
      await load();
      await wait(2100);
      await settle();
      expect(screens.mounts).toBe(opened + 1);
      shows();
    });

    it("only hears states from the screen's own page", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ status: 200 }) as Response),
      );
      await openScreen();
      await load();
      const opened = screens.mounts;
      await post('{"rakazoScreen":"connected"}', "https://elsewhere.example.test/page");
      await post('{"rakazoScreen":"disconnected"}', "https://elsewhere.example.test/page");
      await post('{"rakazoScreen":"connected"}', undefined as unknown as string);
      await wait(1100);
      await settle();
      expect(screens.mounts).toBe(opened);
    });

    it("doesn't reload a screen that never connected or posted something else", async () => {
      await openScreen();
      await load();
      const opened = screens.mounts;
      await post('{"rakazoScreen":"disconnected"}');
      await post('{"rakazoScreen":"connected","detail":"x"}');
      await post('{"rakazoScreen":"disconnected"}');
      await post('{"rakazoScreen":"reconnect"}');
      await post("not json");
      await wait(1100);
      await settle();
      expect(screens.mounts).toBe(opened);
    });
  });

  describe("while the computer boots", () => {
    const stopped: ComputerStatus = { ...botWorking, state: "stopped", busyBotName: null };
    const idle: ComputerStatus = { ...botWorking, busyBotName: null };
    let status: ComputerStatus;
    let boots: { resolve: () => void; reject: (error: Error) => void }[];

    beforeEach(() => {
      boots = [];
      status = stopped;
      rpc.mockImplementation(async (method: string) => {
        if (method === "computer/status") return status;
        if (method === "computer/screenUrl")
          return { url: status.state === "running" ? "https://screen.example.test/embed" : null };
        if (method === "computer/boot")
          return new Promise<void>((resolve, reject) => boots.push({ resolve, reject }));
        return {};
      });
    });

    function previewButton(view: HTMLElement) {
      const element = view.querySelector<HTMLButtonElement>('button[role="button"]');
      if (!element) throw new Error("missing preview");
      return element;
    }

    function tryAgain(view: HTMLElement) {
      return Array.from(view.querySelectorAll("button")).find(
        (button) => button.textContent === "Try again",
      );
    }

    async function finishBoot(next: ComputerStatus) {
      status = next;
      await act(async () => boots.at(-1)?.resolve());
      await settle();
    }

    it("shows the boot in the preview, without covering Back, and blocks a second start", async () => {
      const view = await render();

      expect(calls("computer/boot")).toHaveLength(1);
      expect(view.querySelector("section")).toBeNull();
      expect(view.querySelector("progress")?.getAttribute("data-size")).toBe("large");
      expect(view.textContent).toContain("Booting live desktop…");
      expect(previewButton(view).disabled).toBe(true);
      expect(previewButton(view).getAttribute("aria-label")).toBe("Booting live desktop…");
      expect(previewButton(view).getAttribute("aria-busy")).toBe("true");
      expect(takeControlButtons(view)[0]?.disabled).toBe(true);
      expect(picker.props?.disabled).toBe(true);

      await finishBoot(idle);

      expect(view.querySelector("section")).toBeNull();
      expect(view.querySelector("progress")).toBeNull();
      expect(view.querySelector("iframe")).not.toBeNull();
      expect(preview(view).disabled).toBe(false);
      expect(takeControlButtons(view)[0]?.disabled).toBe(false);
      expect(picker.props?.disabled).toBe(false);
    });

    it("opens the full window once a tapped boot finishes", async () => {
      status = { ...stopped, state: "suspended" };
      const view = await render();
      expect(calls("computer/boot")).toEqual([]);

      await act(async () => preview(view).click());
      await settle();
      expect(view.querySelector("section")).toBeNull();
      expect(view.querySelector("progress")).not.toBeNull();

      await finishBoot(idle);

      expect(view.querySelector("section")).not.toBeNull();
      expect(calls("computer/takeover")).toEqual([]);
    });

    it("leaves the boot to finish on the server when the screen closes", async () => {
      await render();
      expect(calls("computer/boot")).toHaveLength(1);
      act(() => root?.unmount());
      root = undefined;
      const callsBefore = rpc.mock.calls.length;

      status = idle;
      await act(async () => boots[0]?.resolve());
      await settle();

      expect(rpc.mock.calls.length).toBe(callsBefore);
    });

    it.each([
      new Error("Internal server error"),
      Object.assign(new Error("Service failed"), { status: 500 }),
      new Error("HTTP 503 Service unavailable"),
      new Error("Network request failed"),
      new Error("Request timed out"),
    ])("shows friendly recovery for %s", async (error) => {
      const view = await render();
      await act(async () => boots[0]?.reject(error));
      await settle();

      const title = Array.from(view.querySelectorAll("[data-color]")).find(
        (element) => element.textContent === "Couldn't start the computer",
      );
      expect(title?.getAttribute("data-color")).toBe("destructive");
      expect(view.textContent).toContain(
        "Something went wrong while it was starting. Try again in a moment.",
      );
      expect(view.textContent).not.toContain(error.message);
      expect(tryAgain(view)?.getAttribute("data-prominence")).toBe("primary");
      expect(tryAgain(view)?.getAttribute("data-size")).toBe("default");
      expect(tryAgain(view)?.disabled).toBe(false);
    });

    it.each([
      new Error("Network request failed"),
      Object.assign(new Error("Service failed"), { status: 500 }),
    ])("explains retry after a running computer's reconnect fails: %s", async (error) => {
      status = idle;
      const view = await render();
      expect(calls("computer/boot")).toHaveLength(1);
      await act(async () => boots[0]?.reject(error));
      await settle();

      expect(view.textContent).not.toContain("Couldn't start the computer");
      expect(view.textContent).toContain(
        "Something went wrong while it was starting. Try again in a moment.",
      );
      expect(tryAgain(view)?.disabled).toBe(false);
    });

    it("offers Upgrade instead of Try again once the computer hours are spent", async () => {
      const view = await render();
      await act(async () => boots[0]?.reject(new Error(COMPUTER_ALLOWANCE_USED_ERROR)));
      await settle();

      expect(view.textContent).toContain(COMPUTER_ALLOWANCE_USED_ERROR);
      expect(view.textContent).not.toContain("Couldn't start the computer");
      expect(tryAgain(view)).toBeUndefined();
      const upgrade = Array.from(view.querySelectorAll("button")).find(
        (button) => button.textContent === "Upgrade",
      );
      await act(async () => upgrade?.click());
      expect(routerPush).toHaveBeenCalledWith("/billing");
    });

    it("offers Try again after a failed boot", async () => {
      const view = await render();
      expect(tryAgain(view)).toBeUndefined();

      await act(async () => boots[0]?.reject(new Error("Computer is busy")));
      await settle();

      expect(view.textContent).toContain("Computer is busy");
      expect(view.querySelector("progress")).toBeNull();
      expect(preview(view).disabled).toBe(false);
      expect(tryAgain(view)).toBeDefined();

      await act(async () => tryAgain(view)?.click());
      await settle();
      expect(calls("computer/boot")).toHaveLength(2);
      expect(tryAgain(view)).toBeUndefined();
      expect(view.textContent).not.toContain("Computer is busy");
      expect(view.querySelector("progress")).not.toBeNull();

      await finishBoot(idle);
      expect(view.textContent).not.toContain("Computer is busy");
      expect(view.querySelector("iframe")).not.toBeNull();
    });

    it("names the bot using the computer when a boot is refused as busy", async () => {
      const view = await render();
      status = { ...status, busyBotName: "Atlas" };
      await act(async () =>
        boots[0]?.reject(Object.assign(new Error("Computer is busy"), { code: "COMPUTER_BUSY" })),
      );
      await settle();

      expect(view.textContent).toContain("Atlas is using it");
      expect(view.textContent).not.toContain("Couldn't start the computer");
      expect(view.textContent).not.toContain("Computer is busy");
      expect(tryAgain(view)).toBeUndefined();
    });

    it("keeps a failed boot's error and Try again through later status checks", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const view = await render();
        await act(async () => boots[0]?.reject(new Error("Computer is busy")));
        await settle();

        // The next poll reads a stopped computer with no screen and no error of its own.
        await act(async () => vi.advanceTimersByTime(2000));
        await settle();
        expect(calls("computer/screenUrl").length).toBeGreaterThan(0);
        expect(view.textContent).toContain("Computer is busy");
        expect(tryAgain(view)).toBeDefined();

        status = { ...stopped, state: "error" };
        await act(async () => vi.advanceTimersByTime(2000));
        await settle();
        expect(view.textContent).toContain("Computer failed to boot");
        expect(tryAgain(view)).toBeDefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it("drops Try again once a later status shows the computer running", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const view = await render();
        await act(async () => boots[0]?.reject(new Error("Computer is busy")));
        await settle();
        expect(tryAgain(view)).toBeDefined();

        // Another client started it.
        status = idle;
        await act(async () => vi.advanceTimersByTime(2000));
        await settle();
        expect(view.querySelector("iframe")).not.toBeNull();
        expect(tryAgain(view)).toBeUndefined();
        expect(calls("computer/boot")).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("reports a takeover that times out on a running computer", async () => {
      status = idle;
      const base = rpc.getMockImplementation()!;
      rpc.mockImplementation((method: string, ...rest: unknown[]) =>
        method === "computer/takeover"
          ? Promise.reject(
              Object.defineProperty(new Error("Request timed out"), "name", {
                value: "TimeoutError",
              }),
            )
          : base(method, ...rest),
      );
      const view = await render();
      await act(async () => boots[0]?.resolve());
      await settle();
      expect(view.querySelector("iframe")).not.toBeNull();
      const bootsBefore = calls("computer/boot").length;

      await act(async () => takeControlButtons(view)[0]?.click());
      await settle();

      expect(calls("computer/takeover")).toHaveLength(1);
      expect(calls("computer/boot")).toHaveLength(bootsBefore);
      expect(view.textContent).toContain("Request timed out");
      expect(view.textContent).not.toContain("Couldn't start the computer");
      expect(tryAgain(view)).toBeUndefined();
      expect(view.querySelector("section")).toBeNull();
    });

    it("keeps and later hands back a Take control the server granted after timing out", async () => {
      status = idle;
      const base = rpc.getMockImplementation()!;
      rpc.mockImplementation((method: string, ...rest: unknown[]) => {
        if (method !== "computer/takeover") return base(method, ...rest);
        // The server granted control after the app stopped waiting for the answer.
        status = {
          ...idle,
          controlHolder: "user",
          controlBotId: "bot-1",
          controlLeaseId: "lease-1",
        };
        return Promise.reject(
          Object.defineProperty(new Error("Request timed out"), "name", {
            value: "TimeoutError",
          }),
        );
      });
      const view = await render();
      await act(async () => boots[0]?.resolve());
      await settle();

      await act(async () => takeControlButtons(view)[0]?.click());
      await settle();
      expect(view.textContent).not.toContain("Request timed out");
      expect(view.querySelector("section")).not.toBeNull();

      await act(async () =>
        view.querySelector<HTMLButtonElement>('[aria-label="Close computer"]')?.click(),
      );
      await settle();
      expect(calls("computer/release")).toContainEqual([
        "computer/release",
        { botId: "bot-1", leaseId: "lease-1" },
      ]);
    });

    it("keeps following the boot after the request times out", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const view = await render();
        const timeout = Object.defineProperty(new Error("Request timed out"), "name", {
          value: "TimeoutError",
        });
        status = { ...stopped, state: "booting" };
        await act(async () => boots[0]?.reject(timeout));
        await settle();

        expect(view.textContent).not.toContain("Request timed out");
        expect(view.textContent).not.toContain("Could not reach the server");
        expect(tryAgain(view)).toBeUndefined();

        await act(async () => vi.advanceTimersByTime(2000));
        await settle();
        expect(view.querySelector("progress")).not.toBeNull();
        expect(view.textContent).toContain("Booting live desktop…");

        status = idle;
        await act(async () => vi.advanceTimersByTime(2000));
        await settle();
        expect(view.querySelector("progress")).toBeNull();
        expect(view.querySelector("iframe")).not.toBeNull();
        expect(calls("computer/boot")).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // SECONDFIRE: command-lab
  describe("command preview on mobile", () => {
    const labStatus = (mode: "team" | "dedicated"): ComputerStatus => ({
      botId: "bot-1",
      computerId: "computer-1",
      mode,
      kind: "docker",
      state: "running",
      controlHolder: "none",
      controlBotId: null,
      takeoverRequested: false,
      screenAvailable: true,
      screenWidth: 1280,
      screenHeight: 800,
      homeRevision: null,
      busyBotName: null,
      canUpdate: false,
      terminalAvailable: false,
      commandPreviewLab: true,
    });

    const buttonByLabel = (view: HTMLElement, label: string) =>
      [...view.querySelectorAll("button")].find((button) => button.textContent === label);
    // SECONDFIRE: freefall-engine
    enginePhoneCases({ rpc, render, settle, buttonByLabel, status: labStatus("team") });
    pilotTurnPhoneCases({ respond, rpc, render, settle, buttonByLabel, routeParams, pilotChat }); // SECONDFIRE: freefall-engine

    it("confirms scroll, aborts immediately on Stop, keeps Stop across reload, and resets on close", async () => {
      const viewUrl = "https://api.example.test/novnc/session/view/token-1/embed.html";
      const renewedUrl = "https://api.example.test/novnc/session/view/token-2/embed.html";
      let currentUrl = viewUrl;
      let currentStatus = labStatus("dedicated");
      const confirmRequests: Array<{ signal?: AbortSignal; resolve: () => void }> = [];
      rpc.mockImplementation(
        (method: string, _input?: unknown, opts?: { signal?: AbortSignal }) => {
          if (method === "computer/status" || method === "computer/boot") {
            return Promise.resolve(currentStatus);
          }
          if (method === "computer/screenUrl") return Promise.resolve({ url: currentUrl });
          if (method === "computer/confirmCommand") {
            return new Promise<Record<string, unknown>>((resolve) => {
              confirmRequests.push({ signal: opts?.signal, resolve: () => resolve({ ok: true }) });
            });
          }
          return Promise.resolve({});
        },
      );

      const view = await render();
      await act(async () =>
        view.querySelector<HTMLButtonElement>('[aria-label="Open computer"]')?.click(),
      );
      await settle();

      // Propose -> Confirm executes computer/confirmCommand without taking control.
      expect(view.textContent).toContain("Test command");
      await act(async () => buttonByLabel(view, "Scroll down")?.click());
      expect(view.textContent).toContain("Proposed action");
      expect(calls("computer/confirmCommand")).toHaveLength(0);
      expect(calls("computer/takeover")).toHaveLength(0);

      await act(async () => buttonByLabel(view, "Confirm")?.click());
      expect(calls("computer/confirmCommand")).toHaveLength(1);
      expect(calls("computer/takeover")).toHaveLength(0);
      await act(async () => {
        confirmRequests[0]?.resolve();
        await Promise.resolve();
      });
      await settle();
      expect(view.textContent).toContain("Test command");

      // Propose -> Confirm -> immediate Stop aborts signal and survives background/reload renewal.
      await act(async () => buttonByLabel(view, "Scroll down")?.click());
      await act(async () => buttonByLabel(view, "Confirm")?.click());
      await act(async () => buttonByLabel(view, "Stop")?.click());
      expect(confirmRequests[1]?.signal?.aborted).toBe(true);
      expect(view.textContent).toContain("Proposal cancelled");
      await act(async () => {
        confirmRequests[1]?.resolve();
        await Promise.resolve();
      });

      // Stop survives the WebView remount when the app returns to the foreground.
      currentUrl = renewedUrl;
      await setForeground(false);
      expect(view.querySelector("iframe")).toBeNull();
      await setForeground(true);
      expect(view.querySelector("section iframe")).not.toBeNull();
      expect(view.textContent).toContain("Proposal cancelled");
      expect(buttonByLabel(view, "Scroll down")).toBeUndefined();

      // Closing and reopening the full-screen modal resets to ready.
      await act(async () =>
        view.querySelector<HTMLButtonElement>('[aria-label="Close computer"]')?.click(),
      );
      await settle();
      currentStatus = labStatus("team");
      await act(async () =>
        view.querySelector<HTMLButtonElement>('[aria-label="Open computer"]')?.click(),
      );
      await settle();
      expect(view.textContent).toContain("Test command");
      expect(buttonByLabel(view, "Scroll down")).toBeDefined();
    });

    it("shows an error message on mobile when Confirm fails", async () => {
      const viewUrl = "https://api.example.test/novnc/session/view/token-1/embed.html";
      const currentStatus = labStatus("team");
      rpc.mockImplementation((method: string) => {
        if (method === "computer/status" || method === "computer/boot") {
          return Promise.resolve(currentStatus);
        }
        if (method === "computer/screenUrl") return Promise.resolve({ url: viewUrl });
        if (method === "computer/confirmCommand") {
          return Promise.reject(new Error("Computer is updating."));
        }
        return Promise.resolve({});
      });

      const view = await render();
      await act(async () =>
        view.querySelector<HTMLButtonElement>('[aria-label="Open computer"]')?.click(),
      );
      await settle();

      await act(async () => buttonByLabel(view, "Scroll down")?.click());
      await act(async () => buttonByLabel(view, "Confirm")?.click());
      await settle();
      expect(view.textContent).toContain("Computer is updating.");
    });

    // SECONDFIRE: command-lab
    it("shows a live bot proposal inline and in the modal on iPhone, answers via threads/answer, and keeps Stop across reload", async () => {
      const viewUrl = "https://api.example.test/novnc/session/view/token-1/embed.html";
      const renewedUrl = "https://api.example.test/novnc/session/view/token-2/embed.html";
      const proposal = {
        approvalEffectId: "eff-1",
        runId: "run-1",
        threadId: "thread-1",
        messageId: "msg-1",
        text: "Salva il file report.txt",
        detail: "Percorso: notes/report.txt\n\nriga 1\nriga 2\nriga 3\nriga 4 finale",
        detailFormat: "code" as const,
      };
      let currentUrl = viewUrl;
      let currentStatus: ComputerStatus = {
        ...labStatus("team"),
        busyBotName: "Ada",
        pendingProposal: proposal,
      };
      rpc.mockImplementation((method: string) => {
        if (method === "computer/status" || method === "computer/boot") {
          return Promise.resolve(currentStatus);
        }
        if (method === "computer/screenUrl") return Promise.resolve({ url: currentUrl });
        if (method === "threads/answer") return Promise.resolve({ ok: true });
        return Promise.resolve({});
      });

      const view = await render();
      expect(view.textContent).toContain("Salva il file report.txt");
      expect(view.textContent).toContain("riga 4 finale");
      await act(async () => buttonByLabel(view, "Confirm")?.click());
      await settle();
      expect(calls("threads/answer")[0]?.[1]).toMatchObject({
        botId: "bot-1",
        runId: "run-1",
        messageId: "msg-1",
        approvalEffectId: "eff-1",
        answer: "allow",
      });

      // Open full-screen modal while bot is busy -> proposal appears with Confirm and Stop.
      await act(async () =>
        view.querySelector<HTMLButtonElement>('[aria-label="Open computer"]')?.click(),
      );
      await settle();
      expect(view.textContent).toContain("Salva il file report.txt");
      expect(view.textContent).toContain("riga 4 finale");

      // Tapping Stop answers deny and persists Proposal cancelled across reload.
      currentStatus = { ...labStatus("team"), busyBotName: "Ada", pendingProposal: undefined };
      await act(async () => buttonByLabel(view, "Stop")?.click());
      await settle();
      expect(calls("threads/answer")[1]?.[1]).toMatchObject({
        approvalEffectId: "eff-1",
        answer: "deny",
      });
      expect(view.textContent).toContain("Proposal cancelled");

      currentUrl = renewedUrl;
      await setForeground(false);
      expect(view.querySelector("iframe")).toBeNull();
      await setForeground(true);
      expect(view.querySelector("section iframe")).not.toBeNull();
      expect(view.textContent).toContain("Proposal cancelled");
    });
  });
});
