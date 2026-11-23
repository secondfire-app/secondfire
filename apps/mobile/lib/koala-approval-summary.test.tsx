// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { MessageBlock } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act, createContext, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  Platform: { OS: "ios", select: (options: { ios?: unknown }) => options.ios },
  Appearance: { getColorScheme: () => "light", addChangeListener: () => ({ remove() {} }) },
  useWindowDimensions: () => ({ width: 390, height: 900, scale: 1, fontScale: 1 }),
  StyleSheet: { create: <T,>(styles: T) => styles },
  View: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
  TextInput: () => null,
}));
vi.mock("./native/native", () => ({
  native: {},
  useMobileTokens: () => ({}),
  useResolvedAppearance: () => "light",
}));
vi.mock("./appearance/appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("../components/native/native-action-button", () => ({ NativeActionButton: () => null }));
vi.mock("../components/native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../components/cards/secret-ask-sheet", () => ({ SecretAskSheet: () => null }));
vi.mock("../components/vault/vault-item-editor", () => ({ VaultItemEditor: () => null }));
vi.mock("../components/vault/vault-tile", () => ({ VaultTile: () => null }));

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
vi.mock("@rakazo/chat-ui/native", () => ({
  MarkdownLongPressContext: createContext(undefined),
  ChatMarkdown: ({ children }: { children: string }) => <p>{children}</p>,
  withBlockMentions: <T,>(blocks: T) => blocks,
}));
vi.mock("expo-secure-store", () => ({}));
vi.mock("./notifications/live-notifications", () => ({ resumeLiveNotifications: vi.fn() }));
vi.mock("./api/network-cache", () => ({ clearNetworkCache: vi.fn() }));
vi.mock("./artifacts/artifact-open", () => ({ openMobileArtifact: vi.fn() }));
vi.mock("../components/messages/message-caption", () => ({ MessageCaption: () => null }));
vi.mock("../components/bots/bot-avatar", () => ({ BotAvatar: () => null }));
vi.mock("../components/cards/AppConnectCard", () => ({ AppConnectCard: () => null }));
vi.mock("../components/media/audio-attachment", () => ({ AudioAttachment: () => null }));
vi.mock("../components/cards/ChoiceCard", () => ({ ChoiceCard: () => null }));
vi.mock("../components/cards/ImportSetupCard", () => ({ ImportSetupCard: () => null }));
vi.mock("../components/cards/ComputerCard", () => ({ ComputerCard: () => null }));
vi.mock("./pages/page-card", () => ({ PageCard: () => null }));
vi.mock("../components/thread/mcp-app-card", () => ({ McpAppCard: () => null }));
vi.mock("../components/thread/routine-event-row", () => ({ RoutineEventRows: () => null }));
vi.mock("../components/media/inline-image-attachment", () => ({
  InlineImageAttachment: () => null,
}));
vi.mock("../components/cards/change-undo", () => ({
  ChangeUndo: () => null,
  isUndoableChange: () => false,
}));

import { AskBlock } from "../components/thread/ask-block";
import { MessageBubble } from "../components/thread/message-bubble";

it.each([
  ["send_email", "ask"],
  ["delete_email", "ask"],
  ["send_email", "bubble"],
  ["delete_email", "bubble"],
  ...["mcp", "legacy", "unknown"].flatMap((tool) => [
    [tool, "ask"],
    [tool, "bubble"],
  ]),
])("renders %s summary before raw arguments through mobile %s", async (tool, surface) => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const ask: Extract<MessageBlock, { kind: "ask" }> = {
    kind: "ask",
    text: "Review before action → alice@example.test (send_email, archive)",
    approvalEffectId: "fixture-effect",
    detail: "to: alice@example.test\nsubject: Incontro\nbody: Domani\nids: mail-1",
    status: "pending",
    approvalSummary:
      tool === "send_email"
        ? {
            version: 2,
            kind: "email",
            target: "alice@example.test",
            cc: "bob@example.test",
            subject: "Incontro",
            preview: "Domani",
          }
        : tool === "delete_email"
          ? { version: 2, kind: "delete", target: "mail-1" }
          : tool === "mcp"
            ? { version: 2, kind: "tool", target: "send_email", server: "gmail" }
            : tool === "legacy"
              ? { kind: "email", target: "old inferred address", preview: "untrusted" }
              : undefined,
    actions: [
      { id: "allow", label: "Allow once" },
      { id: "deny", label: "Deny" },
    ],
  };
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        surface === "bubble" ? (
          <MessageBubble
            botId="fixture-bot"
            bots={[]}
            showBotSenderName={false}
            canAnswer
            canDismiss={false}
            message={{ id: "fixture-message", role: "bot", blocks: [ask] }}
            onAnswer={async () => {}}
            onOpenBot={() => {}}
            onOpenComputer={() => {}}
            onPreviewFile={() => {}}
            onPreviewImage={() => {}}
            onOpenPeerChat={() => {}}
            actionProps={{}}
          />
        ) : (
          <AskBlock
            ask={ask}
            canAnswer
            canDismiss={false}
            onAnswer={async () => {}}
            onDismiss={async () => {}}
            actionProps={{}}
          />
        ),
      ),
    );
    expect(container.textContent).toContain(
      tool === "send_email"
        ? "Review before sending"
        : tool === "delete_email"
          ? "Review before deleting"
          : "Review before action → alice@example.test (send_email, archive)",
    );
    if (!["mcp", "legacy", "unknown"].includes(tool))
      expect(container.textContent).not.toContain("Review before action");
    expect(container.textContent).not.toContain("old inferred address");
    expect(container.textContent).not.toContain("Use send_email on gmail");
    expect(container.textContent).not.toContain("Review before using the tool");
    if (tool === "send_email")
      expect(container.textContent).toContain(
        "To: alice@example.test\nCc: bob@example.test\nSubject: Incontro\nText: Domani",
      );
    const text = container.textContent ?? "";
    if (["mcp", "legacy", "unknown"].includes(tool)) {
      expect(text).toContain(ask.detail);
      return;
    }
    const title = tool === "send_email" ? "Send an email to alice@example.test" : "Delete mail-1";
    expect(text).toContain(title);
    if (tool === "delete_email") expect(text).toContain("This cannot be undone");
    expect(text.indexOf(title)).toBeLessThan(text.indexOf(ask.detail!));
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
