import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PilotChat } from "../../lib/computers/secondfire-pilot-chat";
import { SecondfirePilotBar } from "./secondfire-pilot-bar";
import { ThreadComposerDock } from "./thread-composer-dock";
import { ThreadFetchErrorNotice } from "./thread-error-notice";

type Props = { children?: ReactNode; label?: string; busy?: boolean };

vi.mock("react-native", () => ({
  AccessibilityInfo: { announceForAccessibility: vi.fn() },
  Alert: { alert: vi.fn() },
  Image: () => null,
  Platform: { OS: "ios", isPad: false },
  Pressable: ({ children }: Props) => <button type="button">{children}</button>,
  ScrollView: ({ children }: Props) => <div>{children}</div>,
  StyleSheet: { create: <T,>(styles: T) => styles },
  Text: ({ children }: Props) => <span>{children}</span>,
  useWindowDimensions: () => ({ height: 800, width: 390, fontScale: 1 }),
  View: ({ children }: Props) => <div>{children}</div>,
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: ({ children }: Props) => <div>{children}</div> },
  interpolate: () => 0,
  useAnimatedStyle: () => ({}),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 50, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("../../lib/native/native", () => ({ native: {}, useMobileTokens: () => ({}) }));
vi.mock("../../lib/appearance/appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("../../lib/i18n/i18n", () => ({ useDateLocale: () => "en" }));
vi.mock("../native/glass-surface", () => ({
  GlassSurface: ({ children }: Props) => <div>{children}</div>,
}));
vi.mock("../native/native-action-button", () => ({
  NativeActionButton: ({ label, busy }: Props) => (
    <button type="button" disabled={busy}>
      {label}
    </button>
  ),
}));
vi.mock("../native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../composer/composer-reply-preview", () => ({ ComposerReplyPreview: () => null }));
vi.mock("../composer/reply-dismiss-button", () => ({ ReplyDismissButton: () => null }));
vi.mock("../cards/run-error-actions", () => ({
  RunErrorRecoveryActions: ({ action }: { action?: { label: string } | null }) => action?.label,
  RunErrorTextAction: ({ label }: Props) => label,
}));
vi.mock("./quote-sheet", () => ({ QuoteSheet: () => null }));
vi.mock("./thread-edge-fade", () => ({ ThreadEdgeFade: () => null }));
vi.mock("../../lib/computers/secondfire-pilot-chat", () => ({
  useAnnouncements: () => undefined,
  usePilotAllow: () => ({ pending: false, run: vi.fn() }),
  usePilotRestart: () => ({ pending: false, run: vi.fn() }),
  usePilotChat: () => ({
    working: true,
    ended: null,
    started: true,
    stop: { pending: false, run: vi.fn() },
    unconfirmed: [{ botId: "bot-2", name: "Leo", computerId: "computer-2" }],
    untold: [
      {
        botId: "bot-1",
        name: "Ada",
        manager: true,
        receivers: [{ key: "acme", name: "Acme", backup: false, told: false }],
      },
    ],
  }),
}));

it("keeps Pilot's Stop next to the message box, under every other notice", () => {
  const text = renderToStaticMarkup(
    <ThreadComposerDock
      hidden={false}
      hasFooter={false}
      keyboardProgress={{ value: 0 } as never}
      columnPadding={{} as never}
      pilot={<SecondfirePilotBar chat={{ botId: "bot-1" } as PilotChat} focused />}
      notice={<ThreadFetchErrorNotice error="No connection" showingSaved={false} />}
      onHeight={() => undefined}
      replyTarget={null}
      authorOf={() => ""}
      replyQuotes={[]}
      onRemoveQuote={() => undefined}
      onCommentQuote={() => undefined}
      onDismissReply={() => undefined}
      attachmentNotice={null}
      attachments={[]}
      onRemoveAttachment={() => undefined}
    >
      <p>message box</p>
    </ThreadComposerDock>,
  );
  const order = ["No connection", "Restart computer", "Allow", "Pilot is working", "Stop</button>"]
    .concat("message box")
    .map((part) => text.lastIndexOf(part));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
});
