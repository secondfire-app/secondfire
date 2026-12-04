// @vitest-environment jsdom

import { BOT_COLORS } from "@rakazo/contracts";
import * as Notifications from "expo-notifications";
import type { ReactNode } from "react";
import { act, createElement, useEffect } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BotSettingsScreen from "../app/bot-settings";
import { resetI18nForTests } from "./i18n/i18n";
import { queryClient } from "./query/query";

const mocks = vi.hoisted(() => ({
  instructions: "",
  description: "",
  crossSpaceCommunication: false,
  color: undefined as string | undefined,
  appearance: undefined as unknown,
  avatarSet: undefined as "organic" | "rakazo" | undefined,
  focus: undefined as string | undefined,
  os: "ios",
  work: [] as unknown[],
  history: [] as unknown[],
  share: vi.fn(),
  docs: [] as unknown[],
  fill: "light-fill",
  deviceVoices: vi.fn(),
  voiceForBot: vi.fn(),
  setVoiceForBot: vi.fn(),
  rpc: vi.fn(),
  loadBot: vi.fn(),
  back: vi.fn(),
  push: vi.fn(),
  navigation: { setParams: vi.fn() },
  stopVoicePlayback: vi.fn(),
  stop: vi.fn(),
  speak: vi.fn(),
  alert: vi.fn(),
  prompt: vi.fn(),
  layouts: new WeakMap<
    HTMLElement,
    (event: { nativeEvent: { layout: { width: number } } }) => void
  >(),
}));
const offered = [
  { identifier: "voice-a", name: "Alice", language: "en-US" },
  { identifier: "voice-b", name: "Beth", language: "en-GB" },
];

vi.mock("./layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("./voice/bot-voices", () => ({
  voiceLabel: (voice: { language: string; name: string }) => `${voice.name} (${voice.language})`,
  deviceVoices: mocks.deviceVoices,
  voiceForBot: mocks.voiceForBot,
  setVoiceForBot: mocks.setVoiceForBot,
}));
vi.mock("./voice/device-voice", () => ({ loadDeviceVoiceEnabled: async () => true }));
vi.mock("./voice/voice", () => ({ stopVoicePlayback: mocks.stopVoicePlayback }));
vi.mock("expo-speech", () => ({ stop: mocks.stop, speak: mocks.speak }));
vi.mock("./api/api-server", () => ({}));
vi.mock("./auth/api-auth", () => ({}));
vi.mock("./api/api-live", () => ({}));
vi.mock("./api/api", () => ({
  currentApiBase: () => "https://api.example.test",
  selectedSpaceId: () => "space-a",
  captureApiRequestContext: async (spaceId: string | null = "space-a") => ({
    apiBase: "https://api.example.test",
    sessionGeneration: 0,
    headers: spaceId ? { "x-rakazo-space-id": spaceId } : {},
  }),
  rpc: async (procedure: string, input?: unknown) => {
    if (
      [
        "bots/update",
        "bots/setComputer",
        "scratchpad/create",
        "scratchpad/update",
        "bots/restoreInstructions",
        "export/bot",
        "threads/clear",
      ].includes(procedure)
    )
      return mocks.rpc(procedure, input);
    if (procedure === "bots/get") {
      await mocks.loadBot();
      return {
        id: "bot-fixture",
        threadId: "thread-fixture",
        name: "Fixture",
        title: "",
        instructions: mocks.instructions,
        description: mocks.description,
        instructionHistory: mocks.history,
        color: mocks.color ?? BOT_COLORS[0],
        avatarSet: mocks.avatarSet,
        koalaAppearance: mocks.appearance,
        autoSpeak: false,
        computerMode: "team",
        fleetManagement: false,
        crossSpaceCommunication: mocks.crossSpaceCommunication,
      };
    }
    if (procedure === "scratchpad/list") return mocks.work;
    if (procedure === "memory/list") return mocks.docs;
    if (procedure === "me") return {};
    return [];
  },
}));
vi.mock("./api/session", () => ({
  currentSessionGeneration: () => 0,
  loadSessionToken: async () => "token",
}));
vi.mock("./notifications/live-notifications", { spy: true });
vi.mock("expo-modules-core", () => ({ requireNativeModule: vi.fn() }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
  deleteItemAsync: async () => undefined,
}));
vi.mock("expo-notifications", () => ({
  getPresentedNotificationsAsync: vi.fn(async () => []),
  dismissNotificationAsync: vi.fn(async () => undefined),
}));
vi.mock("./platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ back: mocks.back, push: mocks.push }),
  useNavigation: () => mocks.navigation,
  useLocalSearchParams: () => ({ botId: "bot-fixture", focus: mocks.focus }),
  useFocusEffect: (effect: () => (() => void) | undefined) => useEffect(effect, [effect]),
}));
vi.mock("react-native", () => {
  const view = ({
    children,
    style,
    accessibilityLabel,
    accessibilityRole,
    accessibilityValue,
    onLayout,
  }: {
    children?: ReactNode;
    style?: unknown;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    accessibilityValue?: { text: string };
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
  }) =>
    createElement(
      "div",
      {
        "data-style": JSON.stringify(style),
        "aria-label": accessibilityLabel,
        role: accessibilityRole,
        "aria-valuetext": accessibilityValue?.text,
        ref: (element: HTMLElement | null) => {
          if (element && onLayout) mocks.layouts.set(element, onLayout);
        },
      },
      children,
    );
  return {
    I18nManager: { isRTL: false },
    Alert: { alert: mocks.alert, prompt: mocks.prompt },
    Share: { share: mocks.share },
    Platform: {
      get OS() {
        return mocks.os;
      },
    },
    useWindowDimensions: () => ({ fontScale: 1 }),
    StyleSheet: { create: (styles: unknown) => styles },
    Modal: view,
    ScrollView: view,
    View: view,
    Text: ({
      children,
      style,
      accessibilityRole,
      allowFontScaling,
    }: {
      children?: ReactNode;
      style: unknown;
      accessibilityRole?: string;
      allowFontScaling?: boolean;
    }) =>
      createElement(
        "span",
        {
          "data-style": JSON.stringify(style),
          role: accessibilityRole,
          "data-font-scaling": allowFontScaling ?? true,
        },
        children,
      ),
    TextInput: ({
      style,
      accessibilityLabel,
      placeholder,
      multiline,
      value,
      onChangeText,
      scrollEnabled,
      editable,
    }: {
      value: string;
      onChangeText?: (value: string) => void;
      scrollEnabled?: boolean;
      editable?: boolean;
      style?: unknown;
      accessibilityLabel?: string;
      placeholder?: string;
      multiline?: boolean;
    }) =>
      createElement("textarea", {
        value,
        disabled: editable === false,
        onChange: () => undefined,
        onInput: (event: { currentTarget: HTMLTextAreaElement }) =>
          onChangeText?.(event.currentTarget.value),
        "data-scroll-enabled": scrollEnabled,
        "data-style": JSON.stringify(style),
        "aria-label": accessibilityLabel,
        "aria-multiline": multiline,
        placeholder,
      }),
    Pressable: ({
      children,
      onPress,
      accessibilityLabel,
      accessibilityHint,
      accessibilityRole,
      accessibilityState,
      style,
      hitSlop,
    }: {
      children?: ReactNode;
      onPress: () => void;
      accessibilityLabel?: string;
      accessibilityHint?: string;
      accessibilityRole?: string;
      accessibilityState?: { expanded?: boolean; checked?: boolean };
      style?: unknown;
      hitSlop?: number;
    }) =>
      createElement(
        "button",
        {
          type: "button",
          onClick: onPress,
          "aria-label": accessibilityLabel,
          "data-hint": accessibilityHint,
          role: accessibilityRole,
          "aria-expanded": accessibilityState?.expanded,
          "aria-checked": accessibilityState?.checked,
          "data-style": JSON.stringify(style),
          "data-hit-slop": hitSlop,
        },
        children,
      ),
  };
});
vi.mock("./appearance/appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("./native/native", () => ({
  native: {
    secondaryLabel: "muted",
    tertiaryLabel: "muted",
    get fill() {
      return mocks.fill;
    },
  },
  useMobileTokens: () => ({ mutedForeground: "muted", foreground: "ink", destructive: "error" }),
  useResolvedAppearance: () => "light",
  useThemedStyles: (createStyles: () => unknown) => createStyles(),
}));
vi.mock("../components/bots/bot-avatar", () => ({ BotAvatar: () => null }));
vi.mock("../components/native/native-segmented-control", () => ({
  NativeSegmentedControl: ({
    options,
    onChange,
  }: {
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  }) =>
    options.map((option) =>
      createElement(
        "button",
        { type: "button", key: option.value, onClick: () => onChange(option.value) },
        option.label,
      ),
    ),
}));
vi.mock("../components/native/native-action-button", () => ({
  NativeActionButton: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  }) => createElement("button", { type: "button", onClick: onPress, disabled }, label),
}));
vi.mock("../components/native/native-switch", () => ({
  NativeSwitch: ({
    accessibilityLabel,
    onValueChange,
    value,
    disabled,
  }: {
    accessibilityLabel: string;
    onValueChange: (value: boolean) => void;
    value: boolean;
    disabled?: boolean;
  }) =>
    createElement("button", {
      type: "button",
      "aria-label": accessibilityLabel,
      role: "switch",
      "aria-checked": value,
      disabled,
      onClick: () => onValueChange(!value),
    }),
}));
vi.mock("../components/native/native-symbol", () => ({
  NativeSymbol: ({ ios, android }: { ios: string; android: string }) =>
    createElement("i", { "data-ios": ios, "data-android": android }),
}));
vi.mock("@expo/ui/community/menu", () => ({
  MenuView: ({
    title,
    actions,
    onPressAction,
    children,
    style,
  }: {
    title: string;
    actions: { id: string; title: string; state: string }[];
    onPressAction: (event: { nativeEvent: { event: string } }) => void;
    children: ReactNode;
    style?: unknown;
  }) =>
    createElement(
      "section",
      { "data-menu": title, "data-style": JSON.stringify(style) },
      children,
      ...actions.map((action) =>
        createElement(
          "button",
          {
            type: "button",
            key: action.id,
            "data-state": action.state,
            onClick: () => onPressAction({ nativeEvent: { event: action.id } }),
          },
          action.title,
        ),
      ),
    ),
}));

describe("Koala appearance on mobile", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    queryClient.clear();
    mocks.crossSpaceCommunication = false;
    mocks.avatarSet = undefined;
    mocks.color = undefined;
    mocks.appearance = undefined;
    vi.clearAllMocks();
    mocks.loadBot.mockReset();
    vi.mocked(Notifications.getPresentedNotificationsAsync).mockResolvedValue([]);
    mocks.focus = undefined;
    mocks.instructions = "";
    mocks.description = "";
    mocks.os = "ios";
    mocks.work = [];
    mocks.history = [];
    mocks.docs = [];
    mocks.fill = "light-fill";
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.deviceVoices.mockResolvedValue(offered);
    mocks.voiceForBot.mockResolvedValue("voice-a");
    mocks.setVoiceForBot.mockResolvedValue(undefined);
    mocks.stop.mockResolvedValue(undefined);
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });
  const expand = async () =>
    act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Advanced"]')!.click());
  const render = async () => {
    await act(async () => root.render(<BotSettingsScreen />));
    await expand();
  };

  it("opens the appearance editor and discards changes on Cancel", async () => {
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    expect(container.textContent).toContain("Ears");
    expect(container.textContent).toContain("Nose");
    expect(container.querySelector('[data-menu="Icon set"]')).toBeNull();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Ears: Folded"]')!.click(),
    );
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Cancel")!
        .click(),
    );
    expect(container.textContent).not.toContain("Ears");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("saves appearance independently of model and voice settings", async () => {
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Ears: Folded"]')!.click(),
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Nose: Wide"]')!.click(),
    );
    mocks.rpc.mockResolvedValueOnce({});
    await act(async () =>
      [...container.querySelectorAll("button")]
        .filter((button) => button.textContent === "Save")
        .at(-1)!
        .click(),
    );
    expect(mocks.rpc).toHaveBeenCalledWith("bots/update", {
      botId: "bot-fixture",
      color: expect.any(String),
      koalaAppearance: { ears: "piegate", nose: "largo", fur: "chiaro" },
    });
    expect(container.textContent).not.toContain("Ears");
  });

  it("keeps a saved photo when changing the pair on the phone", async () => {
    mocks.color = "data:image/png;base64,aGVsbG8=";
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Ears: Folded"]')!.click(),
    );
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Save")!
        .click(),
    );
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      "bots/update",
      expect.objectContaining({
        color: mocks.color,
        koalaAppearance: { ears: "piegate", nose: "classico", fur: "chiaro" },
      }),
    );
  });
  it("discards explicit photo removal on Cancel", async () => {
    mocks.color = "data:image/png;base64,aGVsbG8=";
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Remove photo")!
        .click(),
    );
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Cancel")!
        .click(),
    );
    expect(mocks.rpc).not.toHaveBeenCalled();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    expect(
      [...container.querySelectorAll("button")].some(
        (button) => button.textContent === "Remove photo",
      ),
    ).toBe(true);
  });
  it("shows no selected color or color caption for a draft photo", async () => {
    mocks.color = "data:image/png;base64,aGVsbG8=";
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    const gray = () => container.querySelector<HTMLButtonElement>('[aria-label="Color: Gray"]')!;
    const blue = container.querySelector('[aria-label="Color: Blue"]')!;
    expect(blue.getAttribute("aria-checked")).toBe("false");
    await act(async () => gray().click());
    expect(gray().getAttribute("aria-checked")).toBe("false");
    expect(
      [...container.querySelectorAll("span")].some(
        (el) => el.textContent === "Round, classic nose, light",
      ),
    ).toBe(true);
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((el) => el.textContent === "Remove photo")!
        .click(),
    );
    expect(gray().getAttribute("aria-checked")).toBe("true");
    expect(container.textContent).toContain("Round, classic nose, light, gray");
  });
  // Koala fork (19/11/2026): the nose is dark, so medium fur takes every color, green too.
  it("saves medium fur with green, which medium fur once refused", async () => {
    mocks.color = "#00C972";
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Fur: Medium"]')!.click(),
    );
    expect(container.textContent).not.toContain("Medium fur is not available");
    mocks.rpc.mockResolvedValueOnce({});
    await act(async () =>
      [...container.querySelectorAll("button")]
        .filter((button) => button.textContent === "Save")
        .at(-1)!
        .click(),
    );
    expect(mocks.rpc).toHaveBeenCalledWith("bots/update", {
      botId: "bot-fixture",
      color: "#00C972",
      koalaAppearance: { ears: "classiche", nose: "classico", fur: "medio" },
    });
  });
  it("saves medium fur for a color that allows it", async () => {
    mocks.color = "#2A92FE";
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Fur: Medium"]')!.click(),
    );
    expect(container.textContent).not.toContain("Medium fur is not available");
    expect(container.textContent).not.toContain("Colors turned off");
    mocks.rpc.mockResolvedValueOnce({});
    await act(async () =>
      [...container.querySelectorAll("button")]
        .filter((button) => button.textContent === "Save")
        .at(-1)!
        .click(),
    );
    expect(mocks.rpc).toHaveBeenCalledWith("bots/update", {
      botId: "bot-fixture",
      color: "#2A92FE",
      koalaAppearance: { ears: "classiche", nose: "classico", fur: "medio" },
    });
  });
  it("opens on a look it does not know, showing the starting koala", async () => {
    mocks.color = "#2A92FE";
    mocks.appearance = { ears: "nuove", nose: "nuovo", fur: "scuro" };
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    expect(container.textContent).toContain("Round, classic nose, light, blue");
    expect(
      container.querySelector('[aria-label="Ears: Round"]')?.getAttribute("aria-checked"),
    ).toBe("true");
  });
  it("does not label a custom nose color as blue", async () => {
    mocks.color = "#123456";
    await render();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit avatar"]')!.click(),
    );
    expect(container.textContent).not.toContain("Round, classic nose, light, blue");
  });
});

beforeEach(() => resetI18nForTests("en"));
