import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type {
  Bot,
  ChatModelOption,
  ChatModelView,
  ModelRoleChoice,
  ThreadMessage,
} from "@rakazo/contracts";
import { foldPeerReplies } from "@rakazo/core";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { dictation } from "../../src/lib/calls/dictation";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import { rpc } from "../../src/lib/query/rpc";
import { ChatHeader } from "../../src/pages/shell/chat/chat-header";
import { Composer } from "../../src/pages/shell/composer/composer";
import { KoalaChatViewport } from "../../src/pages/shell/koala-chat-viewport";
import { ComposerModelPickerView } from "../../src/pages/shell/koala-composer-model";
import { Transcript } from "../../src/pages/shell/chat/transcript";
import "../../src/styles.css";

// Invented data, actual composer and picker. No backend or provider is contacted.
await activateUiLocale("it");
const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
const scenario = params.get("scenario");
const state = params.get("state") ?? "rest";
const activeName = params.has("long")
  ? "Koala Manager consulente amministrativo con un nome molto lungo"
  : "Koala Manager";
const running = state.includes("running");
// Exercise the real recording controls without microphone permission, audio or provider requests.
if (state.includes("recording")) {
  dictation.listen = async () => {};
  dictation.stop = () => {};
}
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
const model = (id: string, name: string, provider: string, effort = true): ChatModelOption => ({
  modelId: id,
  name,
  provider,
  credentialId: provider,
  thinkingLevel: effort ? "high" : null,
  thinkingLevels: effort ? ["low", "medium", "high", "max"] : [],
});
const sonnet = model("sonnet", "Sonnet 4.6", "claude");
const opus = model(
  "opus",
  params.has("long") ? "Claude Opus con un nome molto lungo" : "Opus 4.5",
  "claude",
);
const initial: ChatModelView = {
  choice: sonnet,
  effective: sonnet,
  defaultModel: sonnet,
  defaultFromAgent: false,
  noticeId: null,
  unavailableModel: null,
  connections: [
    {
      id: "claude",
      label: "Claude",
      models: [opus, sonnet, model("haiku", "Haiku 4.5", "claude", false)],
    },
    {
      id: "chatgpt",
      label: "ChatGPT",
      models: [model("gpt", "GPT-5.1", "chatgpt"), model("mini", "GPT-5.1 mini", "chatgpt", false)],
    },
    { id: "grok", label: "Grok", models: [model("grok", "Grok 4", "grok")] },
  ],
};
if (scenario === "agent-default") {
  initial.defaultFromAgent = true;
  initial.choice = null;
  initial.effective = opus;
  initial.defaultModel = opus;
}
if (scenario === "empty") {
  initial.connections = [];
  initial.effective = null;
  initial.choice = null;
}
if (scenario === "many")
  initial.connections[0]!.models.push(
    ...Array.from({ length: 9 }, (_, i) =>
      model(`invented-${i}`, `Modello di prova ${i + 1}`, "claude"),
    ),
  );
if (scenario === "notice") {
  initial.unavailableModel = "Sonnet 4.5";
  initial.noticeId = "invented-notice";
}
if (scenario === "unavailable") {
  initial.choice = { ...sonnet, modelId: "temporarily-missing" };
  initial.unavailableChoice = {
    ...sonnet,
    ...initial.choice,
    name: "Modello preferito",
    thinkingLevels: [],
  };
  initial.effective = initial.defaultModel;
}
if (scenario === "effort-only") {
  initial.effective = { ...sonnet, thinkingLevel: "low" };
  initial.defaultModel = initial.effective;
}
function Fixture() {
  const [value, setValue] = useState(initial);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [attachments, setAttachments] = useState(
    state.includes("attachments")
      ? [
          {
            id: "invented-file",
            threadKey: "invented",
            file: new File(["invented"], "allegato-di-prova-con-un-nome-molto-lungo.pdf"),
          },
        ]
      : [],
  );
  const choose = (choice: ModelRoleChoice | null) => {
    const entry = value.connections
      .flatMap((connection) => connection.models)
      .find(
        (entry) => entry.modelId === choice?.modelId && entry.credentialId === choice?.credentialId,
      );
    setValue({
      ...value,
      choice,
      unavailableChoice: null,
      effective:
        choice && entry ? { ...entry, thinkingLevel: choice.thinkingLevel } : value.defaultModel,
    });
  };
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
          draftKey="invented-chat-model"
          activeName={activeName}
          enterToSend
          running={running}
          pendingAttachments={attachments}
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
          onRemoveAttachment={(attachment) =>
            setAttachments(attachments.filter((item) => item.id !== attachment.id))
          }
          onSend={async () => true}
          onStop={async () => {}}
          artifactTarget={{ botId: "invented-agent" }}
          dictationTranscribe
          dictationServerOnly
          modelPicker={
            params.has("baseline") ? undefined : (
              <ComposerModelPickerView
                value={value}
                activeName={activeName}
                group={scenario === "group"}
                onChoose={choose}
                onAcknowledge={() => setValue({ ...value, noticeId: null, unavailableModel: null })}
                onOpenSettings={() => {}}
              />
            )
          }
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
