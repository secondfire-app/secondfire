// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const shared = vi.hoisted(() => ({ items: [] as unknown[], status: "pending" }));

vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  const element =
    (tag: string) =>
    ({ children, onPress, testID, numberOfLines }: Record<string, never>) =>
      createElement(
        tag,
        { "data-testid": testID, "data-lines": numberOfLines, onClick: onPress },
        children,
      );
  return {
    ActivityIndicator: () => null,
    Alert: { alert: vi.fn() },
    Appearance: { getColorScheme: () => "light", addChangeListener: () => ({ remove() {} }) },
    BackHandler: { addEventListener: () => ({ remove() {} }) },
    FlatList: ({
      data,
      renderItem,
    }: {
      data: { id: string }[];
      renderItem: (row: { item: unknown }) => ReactNode;
    }) =>
      createElement(
        "ul",
        null,
        data.map((item) => createElement("li", { key: item.id }, renderItem({ item }))),
      ),
    I18nManager: { isRTL: false },
    Image: () => null,
    Linking: { openURL: vi.fn() },
    Platform: { OS: "ios", select: (options: { ios?: unknown }) => options.ios },
    Pressable: element("div"),
    RefreshControl: () => null,
    ScrollView: element("section"),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
    Text: element("span"),
    TextInput: ({
      accessibilityLabel,
      value,
      onChangeText,
    }: {
      accessibilityLabel?: string;
      value?: string;
      onChangeText?: (next: string) => void;
    }) =>
      createElement("textarea", {
        "aria-label": accessibilityLabel,
        value: value ?? "",
        onChange: (event: { target: { value: string } }) => onChangeText?.(event.target.value),
      }),
    View: element("div"),
    useWindowDimensions: () => ({ width: 393, height: 852, scale: 1, fontScale: 1 }),
  };
});
vi.mock("react-native-reanimated", async () => {
  const { View } = await import("react-native");
  return {
    default: { View },
    useAnimatedStyle: (style: () => unknown) => style(),
    useReducedMotion: () => true,
    useSharedValue: (value: number) => ({ value }),
    withTiming: (value: number) => value,
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react-native-svg", () => ({
  default: () => null,
  Circle: () => null,
  Line: () => null,
  Path: () => null,
  Rect: () => null,
}));
vi.mock("react-native-webview", () => ({ WebView: () => null }));
vi.mock("@expo/ui/community/menu", () => ({
  MenuView: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@secondfire/chat-ui/native", async () => {
  const { createContext } = await import("react");
  return {
    MarkdownLongPressContext: createContext(undefined),
    RemoteImagesContext: createContext(false),
    ChatMarkdown: ({ children }: { children: string }) => <p>{children}</p>,
    withBlockMentions: <T,>(blocks: T) => blocks,
    useNativeLinkConfirm: () => vi.fn(),
    useLinkFavicon: () => ({ icon: null, unusable: () => undefined }),
    remoteImageRenders: () => false,
    markRemoteImageLoaded: () => undefined,
  };
});
vi.mock("../native/native", () => ({
  native: {},
  useMobileTokens: () => ({}),
  useResolvedAppearance: () => "light",
}));
vi.mock("../../components/native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onPress} disabled={disabled}>
      {label}
    </button>
  ),
}));
vi.mock("../query/query", () => ({
  rpcQuery: (path: string) => path,
  refreshRpcQueries: async () => undefined,
  useSave: ({ save }: { save: (input: never, send: unknown) => Promise<unknown> }) => ({
    pending: false,
    error: null,
    run: (input: never) => void save(input, async () => undefined),
  }),
}));
vi.mock("../query/screen-query", () => ({
  useScreenQuery: (path: string) =>
    path === "dashboard/list"
      ? { data: { items: shared.items, pendingCount: 1 }, isPending: false, isError: false }
      : { data: { messages: [] }, isPending: false, isError: false },
}));
vi.mock("../api/roster-signals", () => ({ useSpaceChanges: () => undefined }));
vi.mock("../settings/back-to-settings", () => ({ useBackToSettings: () => undefined }));
vi.mock("../layout/side-insets", () => ({
  useSideInsets: () => ({ paddingLeft: 0, paddingRight: 0 }),
}));
vi.mock("../artifacts/artifact-open", () => ({}));
vi.mock("../notifications/live-notifications", () => ({ resumeLiveNotifications: vi.fn() }));
vi.mock("../api/network-cache", () => ({ clearNetworkCache: vi.fn() }));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));
vi.mock("../../components/cards/AppConnectCard", () => ({ AppConnectCard: () => null }));
vi.mock("../../components/cards/ChoiceCard", () => ({ ChoiceCard: () => null }));
vi.mock("../../components/cards/McpApprovalCard", () => ({ McpApprovalCard: () => null }));
vi.mock("../../components/cards/ToolQuestionCard", () => ({ ToolQuestionCard: () => null }));
vi.mock("../../components/cards/PhoneCallCard", () => ({ PhoneCallCard: () => null }));
vi.mock("../../components/cards/ImportSetupCard", () => ({ ImportSetupCard: () => null }));
vi.mock("../../components/cards/ComputerCard", () => ({ ComputerCard: () => null }));
vi.mock("../../components/cards/change-undo", () => ({
  ChangeUndo: () => null,
  isUndoableChange: () => false,
}));
vi.mock("../../components/cards/secret-ask-sheet", () => ({ SecretAskSheet: () => null }));
vi.mock("../../components/vault/vault-tile", () => ({ VaultTile: () => null }));
vi.mock("../../components/vault/vault-item-editor", () => ({ VaultItemEditor: () => null }));
vi.mock("../../components/integrations/plugin-icon", () => ({ PluginIcon: () => null }));
vi.mock("../../components/bots/bot-avatar", () => ({ BotAvatar: () => null }));
vi.mock("../../components/thread/message-caption", () => ({ MessageCaption: () => null }));
vi.mock("../../components/thread/routine-event-row", () => ({ RoutineEventRows: () => null }));
vi.mock("../../components/media/audio-attachment", () => ({ AudioAttachment: () => null }));
vi.mock("../../components/media/inline-image-attachment", () => ({
  InlineImageAttachment: () => null,
}));
vi.mock("../../components/media/image-attachment-deck", () => ({
  ImageAttachmentDeck: () => null,
}));
vi.mock("../pages/page-card", () => ({ PageCard: () => null }));
vi.mock("../../components/ui/empty-state", () => ({ EmptyState: () => null }));
vi.mock("../../components/ui/load-failure", () => ({ LoadFailure: () => null }));
vi.mock("../../components/ui/loading-indicator", () => ({ LoadingIndicator: () => null }));

import DashboardScreen from "../../app/dashboard/index";

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeAll(() => {
  i18n.load("en", {});
  i18n.activate("en");
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

// Invented addresses, as many as one send allows.
const to = Array.from({ length: 7 }, (_, index) => `to${index}@example.com`);
const cc = Array.from({ length: 3 }, (_, index) => `copy${index}@example.com`);

it.each(["pending", "answered"])(
  "lists every recipient of a %s email on the Dashboard card",
  async (status) => {
    shared.items = [
      {
        id: "card-1",
        botId: "bot-1",
        botName: "Helper",
        title: "Send email?",
        createdAt: new Date().toISOString(),
        trigger: "user",
        kind: "approval",
        messageId: "message-1",
        seq: 1,
        runId: "run-1",
        canAnswer: status === "pending",
        block: {
          kind: "ask",
          text: "Send email?",
          detail: "Monthly report\n\nThe report is ready.",
          detailFormat: "text",
          emailEnvelope: { to, cc },
          emailRecipients: [to[6]],
          status,
          ...(status === "answered" ? { answer: "allow" } : {}),
          approvalEffectId: "effect-1",
          actions: [{ id: "allow", label: "Allow once" }],
        },
      },
    ];
    await act(async () => root.render(<DashboardScreen />));
    await act(async () =>
      container.querySelector<HTMLElement>('[data-testid="dashboard-row-card-1"]')!.click(),
    );
    const card = container.querySelector('[data-testid="dashboard-ask-card"]')!;
    const text = card.textContent ?? "";
    for (const address of [...to, ...cc]) expect(text).toContain(address);
    expect(text).toContain("Cc");
    expect(text).toContain("New");
    expect(text).toContain("Monthly report");
    expect(card.querySelector("[data-lines]")).toBeNull();
    // Recipients come before the yes.
    if (status === "pending") expect(text.indexOf(cc[2]!)).toBeLessThan(text.indexOf("Allow once"));
  },
);

it("puts the standing answer after a long list, with the other buttons", async () => {
  shared.items = [
    {
      id: "card-2",
      botId: "bot-1",
      botName: "Helper",
      title: "Send email?",
      createdAt: new Date().toISOString(),
      trigger: "user",
      kind: "approval",
      messageId: "message-2",
      seq: 1,
      runId: "run-1",
      canAnswer: true,
      block: {
        kind: "ask",
        text: "Send email?",
        detail: "Monthly report\n\nThe report is ready.",
        detailFormat: "text",
        emailEnvelope: { to, cc },
        status: "pending",
        approvalEffectId: "effect-2",
        actions: [
          { id: "allow", label: "Allow once" },
          { id: "always", label: "Allow recipients for this bot" },
          { id: "deny", label: "Deny" },
        ],
      },
    },
  ];
  await act(async () => root.render(<DashboardScreen />));
  await act(async () =>
    container.querySelector<HTMLElement>('[data-testid="dashboard-row-card-2"]')!.click(),
  );
  const card = container.querySelector('[data-testid="dashboard-ask-card"]')!;
  const text = card.textContent ?? "";
  expect(text.match(/Allow recipients for this bot/g)).toHaveLength(1);
  expect(text.indexOf(cc[2]!)).toBeLessThan(text.indexOf("Allow recipients for this bot"));
  expect(text.indexOf("The report is ready.")).toBeLessThan(
    text.indexOf("Allow recipients for this bot"),
  );
});
