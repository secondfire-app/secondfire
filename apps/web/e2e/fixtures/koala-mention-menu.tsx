import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { Bot, ThreadMessage } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import { foldPeerReplies } from "@rakazo/core";
import { useRef } from "react";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import { rpc } from "../../src/lib/query/rpc";
import { ChatHeader } from "../../src/pages/shell/chat/chat-header";
import { Transcript } from "../../src/pages/shell/chat/transcript";
import { Composer } from "../../src/pages/shell/composer/composer";
import { KoalaChatViewport } from "../../src/pages/shell/koala-chat-viewport";
import "../../src/styles.css";

// Invented people and agents, the real chat and «@» menu (20/11/2026). No backend is contacted.
await activateUiLocale("it");
const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
const activeName = "Amministrazione";
const running = false;
const messages: ThreadMessage[] = Array.from({ length: 16 }, (_, index) => ({
  id: `invented-${index}`,
  threadId: "invented-thread",
  seq: index + 1,
  role: "bot",
  createdAt: "2026-11-15T12:00:00.000Z",
  blocks: [
    {
      kind: "text",
      text:
        index === 15
          ? "Ho letto il contratto di assistenza. Ho controllato anche le penali di consegna. Ultima riga della risposta."
          : "Risposta di prova con testo abbastanza lungo da occupare più righe nella conversazione sul telefono.",
    },
  ],
}));
const transcript = foldPeerReplies(messages, { includePeerReceipts: true });
const noop = () => {};
const resolved = async () => {};
const noIds = new Set<string>();
// As in the owner's photo: «Johnny» comes before «Jack», then the agents.
const mentionTargets: ComposerMention[] = [
  ...["Johnny", "Jack", "Giulia", "Marta", "Paolo", "Sara"].map((name, index) => ({
    kind: "user" as const,
    id: `invented-user-${index}`,
    name,
  })),
  ...[
    ["Amministrazione", "#14b8a6"],
    ["Legale", "#f97316"],
    ["Koala Manager", "#8b5cf6"],
  ].map(([name, color], index) => ({
    kind: "bot" as const,
    id: `invented-agent-${index}`,
    name: name!,
    color,
  })),
];
function Fixture() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  return (
    <KoalaChatViewport className="relative flex h-full flex-col bg-background text-foreground">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ChatHeader
          inGroup={false}
          active={{ id: "invented-agent", name: activeName, color: "#3b82f6" } as Bot}
          activeGroup={undefined}
          activeSnapshot={null}
          phoneCallsEnabled={false}
          voiceReady={false}
          inCall={false}
          panelOpen={false}
          onOpenNavigation={noop}
          onTogglePanel={noop}
          onCall={noop}
        />
        <Transcript
          rpc={rpc}
          scrollRef={scrollRef}
          scrollRequest={null}
          onScrollRequestHandled={noop}
          followRequest={0}
          callHoldsSpeaker={false}
          artifactTarget={{ botId: "invented-agent" }}
          transcript={transcript}
          showToolActivity={false}
          olderCursor={null}
          unreadAfterSeq={null}
          loadingOlder={false}
          answerableAskIds={noIds}
          dismissableAskIds={noIds}
          running={running}
          workingBots={[]}
          onLoadOlder={noop}
          onOpenBot={noop}
          onAnswer={resolved}
          onReply={noop}
          onMarkUnread={noop}
          onQuote={noop}
          onReact={resolved}
          onJumpToMessage={noop}
          onOpenPeerMessages={noop}
          peerBot={() => undefined}
          onRefresh={resolved}
          onBotChanged={resolved}
          onAddRoutine={noop}
          voiceReady={false}
          speakingMessageId={null}
          onSpeak={noop}
          onOpenComputer={noop}
          onReleaseComputer={resolved}
        />
      </div>
      <div data-koala-chat-composer className="pointer-events-none relative z-30 -mt-7">
        <Composer
          draftKey="invented-mention-menu"
          activeName={activeName}
          enterToSend
          running={running}
          pendingAttachments={[]}
          attachmentNotice={null}
          sendError={null}
          onOpenModels={() => {}}
          onOpenConnections={() => {}}
          onOpenBilling={() => {}}
          runError={null}
          runErrorId={null}
          onRunErrorPresented={() => {}}
          onDismissError={() => {}}
          sending={false}
          fileInputRef={fileInputRef}
          onAttachmentPick={() => false}
          onRemoveAttachment={noop}
          mentionTargets={mentionTargets}
          agentSkills={[]}
          onSend={async () => true}
          onStop={async () => {}}
          artifactTarget={{ botId: "invented-agent" }}
          dictationTranscribe
          dictationServerOnly
        />
      </div>
    </KoalaChatViewport>
  );
}
createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <Fixture />
  </I18nProvider>,
);
