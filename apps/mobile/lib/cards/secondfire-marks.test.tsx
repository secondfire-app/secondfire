// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { MessageBlock } from "@secondfire/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { MobileMessage } from "../api/mobile-types";

const RLO = "\u202E";
const shared = vi.hoisted(() => ({
  items: [] as unknown[],
  sent: [] as { answer: string; values?: unknown }[],
}));

vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  const element =
    (tag: string) =>
    ({ children, onPress, testID }: Record<string, never>) =>
      createElement(tag, { "data-testid": testID, onClick: onPress }, children);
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
      editable,
      onChangeText,
    }: {
      accessibilityLabel?: string;
      value?: string;
      editable?: boolean;
      onChangeText?: (next: string) => void;
    }) =>
      createElement("textarea", {
        "aria-label": accessibilityLabel,
        value: value ?? "",
        readOnly: editable === false,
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
  MenuView: ({
    children,
    title,
    actions,
  }: {
    children: ReactNode;
    title?: string;
    actions: { id: string }[];
  }) => (
    <span data-menu={actions.map((action) => action.id).join()} data-menu-title={title ?? ""}>
      {children}
    </span>
  ),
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
  useSave: ({ save }: { save: (input: never, send: unknown) => unknown }) => ({
    pending: false,
    error: null,
    run: (input: never) =>
      void save(input, async (_: string, body: never) => shared.sent.push(body)),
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
vi.mock("../../components/native/native-switch", () => ({ NativeSwitch: () => null }));
vi.mock("../../components/ui/menu-picker", () => ({
  MenuPicker: ({ choices }: { choices: { label: string }[] }) => (
    <span>{choices.map((choice) => choice.label).join()}</span>
  ),
}));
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
import { OutgoingDraftCard } from "../../components/cards/OutgoingDraftCard";
import { ToolQuestionCard } from "../../components/cards/ToolQuestionCard";
import { AskBlock } from "../../components/thread/ask-block";
import { MessageBubble } from "../../components/thread/message-bubble";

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

const render = (node: ReactNode) => act(async () => root.render(node));
const notice = () => container.querySelector('[data-testid="reversing-marks-notice"]');
/** The warning is read before what it warns about and before any button after it. */
const warnsBefore = (text: string) => {
  const all = container.textContent ?? "";
  expect(notice()?.textContent).toMatch(/^Warning/);
  expect(all).not.toContain(RLO);
  expect(all.indexOf(notice()!.textContent!)).toBeLessThan(all.indexOf(text));
};

it("warns on the Dashboard card before its text and buttons", async () => {
  shared.items = [
    {
      id: "card-1",
      botId: "bot-1",
      botName: "Helper",
      title: `Send invoice ${RLO}fdp.exe?`,
      createdAt: new Date().toISOString(),
      trigger: "user",
      kind: "approval",
      messageId: "message-1",
      seq: 1,
      runId: "run-1",
      canAnswer: true,
      block: {
        kind: "ask",
        text: `Send invoice ${RLO}fdp.exe?`,
        detail: "Body",
        status: "pending",
        approvalEffectId: "effect-1",
        actions: [{ id: "allow", label: "Allow once" }],
      },
    },
  ];
  await render(<DashboardScreen />);
  expect(container.textContent).toContain("Send invoice \\u{202e}fdp.exe?");
  await act(async () =>
    container.querySelector<HTMLElement>('[data-testid="dashboard-row-card-1"]')!.click(),
  );
  expect(container.textContent).toContain("\\u{202e}");
  warnsBefore("\\u{202e}fdp.exe");
});

it.each([
  [`Which file ${RLO}fdp.exe`, true],
  ["\u05E9\u05DC\u05D5\u05DD\u200F \u0645\u0631\u062D\u0628\u0627\u061C", false],
])("marks a question card only for reversing characters: %s", async (text, marked) => {
  await render(
    <AskBlock
      ask={{ kind: "ask", text, status: "pending" }}
      canAnswer
      canDismiss
      onAnswer={async () => undefined}
      onDismiss={async () => undefined}
      actionProps={{}}
    />,
  );
  if (marked) warnsBefore("\\u{202e}fdp.exe");
  else {
    expect(notice()).toBeNull();
    expect(container.textContent).toContain(text);
  }
});

it("warns above an answered approval in the chat", async () => {
  const message = {
    id: "message-1",
    role: "bot",
    blocks: [
      {
        kind: "ask",
        text: `Send invoice ${RLO}fdp.exe?`,
        status: "answered",
        answer: "allow",
        approvalEffectId: "effect-1",
        actions: [{ id: "allow", label: "Allow once" }],
      },
    ],
  } as MobileMessage;
  await render(
    <MessageBubble
      botId="bot-1"
      bots={[]}
      showBotSenderName={false}
      message={message}
      canAnswer={false}
      canDismiss={false}
      onAnswer={async () => undefined}
      onOpenBot={() => undefined}
      onOpenComputer={() => undefined}
      onPreviewFile={() => undefined}
      onPreviewImage={() => undefined}
      onOpenPeerChat={() => undefined}
      actionProps={{}}
    />,
  );
  warnsBefore("\\u{202e}fdp.exe");
});

const field = (label: string) =>
  container.querySelector<HTMLTextAreaElement>(`[aria-label="${label}"]`)!;
/** A keyboard, dictation or a late composition: the control takes a value and reports it. */
const put = (label: string, value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    set.call(field(label), value);
    field(label).dispatchEvent(new Event("input", { bubbles: true }));
  });

it.each(["Subject", "To", "Cc", "Bcc", "Message"])(
  "keeps a marked %s read-only until asked, and sends what the field holds",
  async (label) => {
    const key = { Subject: "subject", To: "to", Cc: "cc", Bcc: "bcc", Message: "body" }[label]!;
    const clean = {
      kind: "email" as const,
      to: "a@example.com",
      cc: "c@example.com",
      bcc: "b@example.com",
      subject: "Invoice",
      body: "See",
    };
    const written = "\\u{202e}";
    const original = clean[key as "to"];
    const values = { ...clean, [key]: `${original}${RLO}${written}` };
    shared.sent = [];
    await render(
      <OutgoingDraftCard
        block={{
          kind: "ask",
          text: "Mail",
          status: "pending",
          outgoingDraft: {
            source: "Mail",
            values,
            keys: { to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: "text" },
          },
        }}
        messageId="message-1"
        runId="run-1"
        target={{ botId: "bot-1" }}
        canAnswer
      />,
    );
    const sent = () => JSON.parse(shared.sent.at(-1)!.answer).outgoingDraft;
    expect(field(label).value).toBe(`${original}${written}${written}`);
    expect(field(label).readOnly).toBe(true);
    warnsBefore("Send");
    await put(label, "something else");
    expect(field(label).value).toBe(`${original}${written}${written}`);
    if (
      ![...container.querySelectorAll("button")].find((b) => b.textContent === "Send")!.disabled
    ) {
      await press("Send");
      expect(sent()).toEqual(values);
    }

    await press("Remove the marks and edit");
    expect(field(label).readOnly).toBe(false);
    expect(field(label).value).toBe(`${original}${written}`);
    await press("Undo the edit");
    expect(field(label).value).toBe(`${original}${written}${written}`);
    await press("Remove the marks and edit");
    await put(label, `${original}\u2066`);
    expect(field(label).value).toBe(original);
    expect(container.textContent).toContain("reverses text was removed");
    await press("Send");
    expect(sent()).toEqual(clean);
  },
);

const bubble = (blocks: unknown[]) => (
  <MessageBubble
    botId="bot-1"
    bots={[]}
    showBotSenderName={false}
    message={{ id: "message-2", role: "bot", blocks } as MobileMessage}
    canAnswer
    canDismiss
    onAnswer={async (_message: unknown, answer: unknown) =>
      void shared.sent.push({ answer: String(answer) })
    }
    onOpenBot={() => undefined}
    onOpenComputer={() => undefined}
    onPreviewFile={() => undefined}
    onPreviewImage={() => undefined}
    onOpenPeerChat={() => undefined}
    actionProps={{}}
  />
);
const press = (label: string) =>
  act(async () =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === label)!.click(),
  );

it("keeps marked instructions read-only until asked, and Cancel goes back", async () => {
  const written = "\\u{202e}";
  const after = `Be kind ${RLO}txt. Write ${written}.`;
  shared.sent = [];
  await render(
    bubble([
      {
        kind: "ask",
        text: "Update instructions?",
        status: "pending",
        approvalEffectId: "effect-1",
        instructionUpdate: { botId: "bot-1", before: "Be", after, reason: "r" },
        actions: [{ id: "allow", label: "Allow once" }],
      },
    ]),
  );
  await press("Edit");
  expect(field("Instructions").readOnly).toBe(true);
  expect(field("Instructions").value).toBe(`Be kind ${written}txt. Write ${written}.`);
  await press("Apply");
  expect(JSON.parse(shared.sent[0]!.answer)).toEqual({ instructions: after });
  await press("Remove the marks and edit");
  await put("Instructions", "Other");
  await press("Cancel");
  await press("Edit");
  expect(field("Instructions").value).toBe(`Be kind ${written}txt. Write ${written}.`);
});

it("draws a mark written as a reference before Markdown can produce it", async () => {
  await render(
    bubble([{ kind: "ask", text: "Open &#x202e;fdp.exe?", actions: [{ id: "a", label: "A" }] }]),
  );
  expect(notice()).not.toBeNull();
  expect(container.textContent).not.toContain("&#x202e;");
});

it("does not warn in the chat for a code that is only written", async () => {
  await render(
    bubble([{ kind: "ask", text: "Type \\u{202e}?", actions: [{ id: "a", label: "A" }] }]),
  );
  expect(notice()).toBeNull();
});

it("keeps a value a tool filled in read-only, and answers with the original", async () => {
  const value = `report ${RLO}fdp.exe`;
  await render(
    <ToolQuestionCard
      messageId="m"
      target={{ botId: "b" }}
      canAnswer
      block={
        {
          kind: "tool_question",
          status: "pending",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          question: {
            source: "Tool",
            message: "Which file?",
            fields: [
              {
                name: "file",
                label: "File",
                type: "text",
                required: true,
                maxLength: 200,
                default: value,
              },
              {
                name: "kind",
                label: "Kind",
                type: "choice",
                required: true,
                options: [{ value: `v${RLO}`, label: `Label ${RLO}fdp` }],
                default: `v${RLO}`,
              },
            ],
          },
        } as Extract<MessageBlock, { kind: "tool_question" }>
      }
    />,
  );
  const input = container.querySelector("textarea")!;
  expect(input.value).toBe("report \\u{202e}fdp.exe");
  expect(input.readOnly).toBe(true);
  expect(container.textContent).toContain("Label \\u{202e}fdp");
  expect(container.textContent).not.toContain(RLO);
  await act(async () =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === "Accept")!.click(),
  );
  expect(shared.sent.at(-1)!.values).toEqual({ file: value, kind: `v${RLO}` });
});

it("puts a standing answer about recipients after them, out of the menu above", async () => {
  await render(
    bubble([
      {
        kind: "ask",
        text: "Send email?",
        status: "pending",
        approvalEffectId: "effect-1",
        detail: "Invoice\n\nSee",
        emailEnvelope: { to: ["a@example.com"], cc: ["last@example.com"] },
        actions: [
          { id: "allow", label: "Allow once" },
          { id: "always", label: "Always allow" },
          { id: "deny", label: "Deny" },
        ],
      },
    ]),
  );
  expect(container.querySelector("[data-menu]")!.getAttribute("data-menu")).toBe(
    "approval-settings",
  );
  const button = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Allow recipients for this bot",
  )!;
  const address = [...container.querySelectorAll("span")].find(
    (node) => node.textContent === "last@example.com",
  )!;
  expect(address.compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

it("warns on the menu from the card as stored, as the card does", async () => {
  await render(
    bubble([
      {
        kind: "ask",
        text: "Change routine?",
        status: "pending",
        approvalEffectId: "effect-1",
        detail: "Daily",
        routineUpdate: {
          kind: "update",
          routineName: `Report ${RLO}`,
          changes: [{ field: "name", before: "a", after: "b" }],
        } as never,
        actions: [
          { id: "allow", label: "Allow once" },
          { id: "always", label: "Always allow" },
          { id: "deny", label: "Deny" },
        ],
      },
    ]),
  );
  expect(notice()).not.toBeNull();
  expect(container.querySelector("[data-menu]")!.getAttribute("data-menu-title")).toContain(
    "Warning",
  );
});

it("starts a draft again when it is replaced while open, and keeps typing otherwise", async () => {
  const card = (body: string) => (
    <OutgoingDraftCard
      block={{
        kind: "ask",
        text: "Mail",
        status: "pending",
        outgoingDraft: {
          source: "Mail",
          values: { kind: "email", to: "a@example.com", subject: "S", body },
          keys: { to: "to", subject: "subject", body: "text" },
        },
      }}
      messageId="message-1"
      runId="run-1"
      target={{ botId: "bot-1" }}
      canAnswer
    />
  );
  await render(card("first"));
  await put("Message", "typed");
  await render(card("first"));
  expect(field("Message").value).toBe("typed");
  await render(card(`second${RLO}`));
  expect(field("Message").value).toBe("second\\u{202e}");
  expect(field("Message").readOnly).toBe(true);
});
