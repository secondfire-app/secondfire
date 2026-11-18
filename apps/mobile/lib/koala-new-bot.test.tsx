// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NewBot from "../app/new-bot";
import { resetI18nForTests } from "./i18n/i18n";

const mocks = vi.hoisted(() => ({
  params: {} as { spaceId?: string },
  roster: vi.fn(),
  create: vi.fn(),
}));

type Props = Record<string, unknown> & { children?: ReactNode; style?: unknown };
vi.mock("react-native", () => {
  const view = ({ children, accessibilityLabel, accessibilityLiveRegion }: Props) =>
    createElement(
      "div",
      { "aria-label": accessibilityLabel, "data-live": accessibilityLiveRegion },
      children,
    );
  return {
    View: view,
    ScrollView: view,
    Text: ({ children, accessibilityLiveRegion }: Props) =>
      createElement("span", { "data-live": accessibilityLiveRegion }, children),
    TextInput: ({ value, onChangeText, accessibilityLabel }: Props) =>
      createElement("input", {
        "aria-label": accessibilityLabel,
        value,
        onChange: (event: { target: { value: string } }) =>
          (onChangeText as (text: string) => void)(event.target.value),
      }),
    Pressable: ({
      children,
      onPress,
      accessibilityLabel,
      accessibilityHint,
      accessibilityState,
      disabled,
      style,
    }: Props & {
      onPress?: () => void;
      accessibilityState?: { checked?: boolean; disabled?: boolean };
    }) =>
      createElement(
        "button",
        {
          type: "button",
          onClick: onPress,
          disabled,
          "aria-label": accessibilityLabel,
          "data-hint": accessibilityHint,
          "aria-checked": accessibilityState?.checked,
          "data-style": JSON.stringify(style),
        },
        children,
      ),
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  };
});
vi.mock("./platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mocks.params,
  useRouter: () => ({ back: vi.fn(), dismiss: vi.fn(), push: vi.fn() }),
}));
vi.mock("../components/bots/bot-avatar", () => ({
  BotAvatar: ({
    koalaAppearance,
    size,
  }: {
    koalaAppearance?: { ears: string; nose: string; fur: string };
    size: number;
  }) =>
    createElement("i", {
      "data-size": size,
      "data-look": koalaAppearance
        ? `${koalaAppearance.ears}/${koalaAppearance.nose}/${koalaAppearance.fur}`
        : "",
    }),
}));
vi.mock("../components/native/native-action-button", () => ({
  NativeActionButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, label),
}));
vi.mock("../components/native/sheet-header", () => ({ cancelHeaderOptions: () => ({}) }));
vi.mock("./api/api", () => ({
  rpc: vi.fn(async () => ({})),
  currentApiBase: () => "http://api.test",
  selectedSpaceId: () => null,
  captureApiRequestContext: async (spaceId: string | null = null) => ({
    apiBase: "http://api.test",
    sessionGeneration: 1,
    headers: spaceId ? { "x-rakazo-space-id": spaceId } : {},
  }),
}));
vi.mock("./api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("./inbox/create-inbox-bot", () => ({
  askForModelBeforeFirstBot: async () => false,
  koalaRosterForSpace: (spaceId?: string) => mocks.roster(spaceId),
  createInboxBot: (request: unknown) => mocks.create(request),
}));
vi.mock("./inbox/inbox-changes", () => ({ openChatFromInbox: () => true }));
vi.mock("./native/native", () => ({
  native: { fill: "fill" },
  useMobileTokens: () => ({
    background: "#FFFFFF",
    foreground: "#141414",
    mutedForeground: "#888888",
    border: "#CCCCCC",
    secondary: "#EEEEEE",
    destructive: "red",
  }),
}));
vi.mock("./layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("./api/user-error", () => ({ errorText: () => "error" }));

describe("Koala on the phone's New agent screen", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    resetI18nForTests("en");
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.params = {};
    mocks.roster.mockReset();
    mocks.create.mockReset();
    mocks.create.mockResolvedValue("created");
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });
  const large = () => container.querySelector('i[data-size="112"]')!.getAttribute("data-look");
  const create = async () => {
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('input[aria-label="Name"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        input,
        "Scout",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Create")!
        .click(),
    );
    return mocks.create.mock.lastCall![0].input;
  };

  it("reads the list of the space it creates in, and shows the koala it proposes", async () => {
    mocks.params = { spaceId: "space-2" };
    mocks.roster.mockResolvedValue([]);
    await act(async () => root.render(<NewBot />));
    expect(mocks.roster).toHaveBeenCalledWith("space-2");
    expect(large()).toMatch(/^\w+\/\w+\/chiaro$/);
    expect(container.textContent).not.toContain("assigned when the agent is created");
    const input = await create();
    expect(input).not.toHaveProperty("koalaAppearance");
    expect(Object.values(input.koalaAppearanceProposal).join("/")).toBe(large());
  });

  it("says the koala is assigned at creation while it cannot know the list", async () => {
    mocks.roster.mockRejectedValue(new Error("offline"));
    await act(async () => root.render(<NewBot />));
    expect(container.textContent).toContain("The koala is assigned when the agent is created.");
    const input = await create();
    expect(input).not.toHaveProperty("koalaAppearance");
    expect(input).not.toHaveProperty("koalaAppearanceProposal");
  });

  it("sends a look as chosen once the person picks a row", async () => {
    mocks.roster.mockResolvedValue([]);
    await act(async () => root.render(<NewBot />));
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Ears: Fringed"]')!.click(),
    );
    const input = await create();
    expect(input.koalaAppearance.ears).toBe("ciuffo");
    expect(input).not.toHaveProperty("koalaAppearanceProposal");
  });
});
