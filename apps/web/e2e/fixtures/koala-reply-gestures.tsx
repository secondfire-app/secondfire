import { I18nProvider } from "@lingui/react";
import type { MessageBlock, MessageReaction, ThreadMessage } from "@rakazo/contracts";
import { foldPeerReplies } from "@rakazo/core";
import { DEFAULT_BOT_AVATAR_COLOR } from "@rakazo/ui-web";
import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { bootstrapI18n, i18n } from "../../src/lib/locale/i18n";
import { queryClient } from "../../src/lib/query/query";
import { rpc } from "../../src/lib/query/rpc";
import { Transcript } from "../../src/pages/shell/chat/transcript";
import { KoalaChatViewport } from "../../src/pages/shell/koala-chat-viewport";
import type { KoalaCheckScopeValue } from "../../src/pages/shell/koala-check-scope";
import { KoalaCheckProvider } from "../../src/pages/shell/koala-check-scope";
import { useMobileSidebar } from "../../src/pages/shell/sidebar/use-mobile-sidebar";
import "../../src/styles.css";

// Koala fork, rispondere a un messaggio dal telefono (22/11/2026): the real transcript over
// invented messages, with the Shell's own sidebar swipe and its edge strip around it, and a
// plain field in the composer's place. What a gesture or a menu entry did is written on the
// page (`data-*` on the root), so the spec reads it back.

const params = new URLSearchParams(window.location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle("dark", theme === "dark");

const BOT = { botId: "bot-1", name: "Lia", color: DEFAULT_BOT_AVATAR_COLOR };
const ME = "person-1";

let seq = 0;
function message(
  role: ThreadMessage["role"],
  blocks: MessageBlock[],
  extra: Partial<ThreadMessage> = {},
): ThreadMessage {
  seq += 1;
  return {
    id: `message-${seq}`,
    threadId: "thread-1",
    seq,
    role,
    blocks,
    ...(role === "bot" ? { botId: BOT.botId } : {}),
    createdAt: new Date(Date.UTC(2026, 10, 22, 9, seq)).toISOString(),
    ...extra,
  };
}
const text = (value: string): MessageBlock[] => [{ kind: "text", text: value }];

const TABLE = [
  "| Fattura | Cliente | Emessa il | Scadenza | Imponibile | IVA | Totale | Stato |",
  "| --- | --- | --- | --- | ---: | ---: | ---: | --- |",
  "| 2026/118 | Ferramenta Lucciola | 03/11/2026 | 30/11/2026 | 1.016,39 | 223,61 | 1.240,00 | In attesa |",
  "| 2026/119 | Palestra Atena | 05/11/2026 | 05/12/2026 | 2.459,02 | 540,98 | 3.000,00 | Pagata |",
  "| 2026/120 | Panificio Immaginario | 09/11/2026 | 09/12/2026 | 655,74 | 144,26 | 800,00 | Pagata |",
].join("\n");

const CODE = [
  "```sh",
  "koala fatture esporta --mese 2026-11 --formato csv --cartella consegne/fatture-di-novembre --con-intestazioni --separatore punto-e-virgola",
  "```",
].join("\n");

// A reply with what Markdown draws: bold, a list, a small table.
const RICH = [
  "**Riepilogo di novembre**",
  "",
  "- Fatture emesse: **3**",
  "- Pagate: 2",
  "- In attesa: *1*",
  "",
  "| Cliente | Totale |",
  "| --- | ---: |",
  "| Ferramenta Lucciola | 1.240,00 |",
  "| Palestra Atena | 3.000,00 |",
].join("\n");

// A reply taller than the room a phone leaves above the sheet.
const LONG = Array.from(
  { length: 9 },
  (_, index) =>
    `Punto ${index + 1}. La fattura ${118 + index} del mese di novembre è stata controllata riga per riga con l'estratto conto della banca.`,
)
  .concat("Fine del controllo: tutto torna.")
  .join("\n\n");

const initial: ThreadMessage[] = [
  message("user", text("Ciao Lia, mi prepari il riepilogo delle fatture di novembre?")),
  message(
    "bot",
    text(
      "Certo. A novembre ci sono tre fatture: due pagate e una in attesa. Il dettaglio è su https://example.com/fatture-novembre.",
    ),
  ),
  message("bot", text(TABLE)),
  message("user", text("Grazie. La fattura in attesa di chi è?")),
  message("bot", text("È della Ferramenta Lucciola: 1.240 euro, scadenza 30 novembre.")),
  message("user", text("👍"), { replyToMessageId: "message-5" }),
  message("user", text("Con quale comando esporto tutto?")),
  message("bot", text(`Con questo:\n\n${CODE}`)),
  message("bot", text(RICH)),
  message("bot", text(LONG)),
  message("user", [
    { kind: "text", text: "Ti mando la foto della ricevuta." },
    { kind: "image", artifactId: "png-1", mimeType: "image/png", name: "ricevuta-lucciola.png" },
  ]),
  message("bot", [
    { kind: "image", artifactId: "png-2", mimeType: "image/png", name: "grafico-novembre" },
  ]),
  message("user", text("Perfetto. Mi ricordi anche la scadenza della Palestra Atena?")),
  message("bot", text("La Palestra Atena ha pagato il 12 novembre: non c'è niente in sospeso.")),
  message("user", text("E il Panificio Immaginario?")),
  message("bot", text("Pagata anche quella, il 15 novembre.")),
  message("user", text("Ottimo. Allora resta solo la Ferramenta Lucciola.")),
  message(
    "bot",
    text("Sì. Se vuoi le mando un promemoria il 25 novembre, cinque giorni prima della scadenza."),
  ),
];

const NO_IDS = new Set<string>();
const noop = () => {};
const resolved = async () => {};

function Fixture() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { mobileSidebarOpen, setMobileSidebarOpen, swipeHandlers } = useMobileSidebar();
  const [messages, setMessages] = useState(initial);
  const [reply, setReply] = useState<{ message: ThreadMessage; quote: string | null } | null>(null);
  const [unread, setUnread] = useState<string>();
  const [corrected, setCorrected] = useState<string>();
  // The «NUOVO» line can arrive late, as on the server: the spec makes it arrive when it wants.
  const [unreadAfterSeq, setUnreadAfterSeq] = useState<number | null>(null);
  useEffect(() => {
    (window as unknown as { koalaFixture: unknown }).koalaFixture = {
      unreadAfter: (after: number | null) => setUnreadAfterSeq(after),
    };
  }, []);
  const transcript = useMemo(
    () => foldPeerReplies(messages, { includePeerReceipts: true }),
    [messages],
  );
  const checks = useMemo<KoalaCheckScopeValue>(
    () => ({
      draft: null,
      correct: (target) => setCorrected(target.id),
      close: noop,
      openChecks: noop,
    }),
    [],
  );
  // As the server does: a reaction is added, never taken away.
  const react = async (target: ThreadMessage, reaction: MessageReaction) => {
    setMessages((current) => [
      ...current,
      message("user", text(reaction), { replyToMessageId: target.id }),
    ]);
  };
  return (
    <div
      data-testid="shell-root"
      data-sidebar={mobileSidebarOpen ? "open" : "closed"}
      data-reply-to={reply?.message.id}
      data-reply-quote={reply?.quote ?? undefined}
      data-marked-unread={unread}
      data-corrected={corrected}
      {...swipeHandlers}
      className="relative flex h-dvh flex-col overflow-hidden bg-background text-foreground"
    >
      {/* The Shell's own frame of the chat on a phone: it is what keeps a chat that is at its
          end at its end when the field under it changes height. */}
      <KoalaChatViewport className="isolate flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {mobileSidebarOpen ? (
          <button
            type="button"
            data-testid="fixture-sidebar"
            onClick={() => setMobileSidebarOpen(false)}
            className="absolute inset-y-0 start-0 z-40 w-64 bg-muted p-4 text-start"
          >
            Barra laterale (tocca per chiudere)
          </button>
        ) : (
          <div
            data-sidebar-swipe-edge=""
            data-testid="mobile-sidebar-swipe-edge"
            aria-hidden="true"
            className="absolute bottom-20 start-0 top-16 z-20 w-8 touch-none md:hidden"
          />
        )}
        <KoalaCheckProvider value={checks}>
          <Transcript
            rpc={rpc}
            scrollRef={scrollRef}
            scrollRequest={null}
            onScrollRequestHandled={noop}
            followRequest={0}
            callHoldsSpeaker={false}
            artifactTarget={{ botId: BOT.botId }}
            transcript={transcript}
            meId={ME}
            showToolActivity={false}
            olderCursor={null}
            unreadAfterSeq={unreadAfterSeq}
            loadingOlder={false}
            answerableAskIds={NO_IDS}
            dismissableAskIds={NO_IDS}
            running={false}
            workingBots={[]}
            onLoadOlder={noop}
            onOpenBot={noop}
            onAnswer={resolved}
            onReply={(target) => {
              setReply({ message: target, quote: null });
              document.querySelector<HTMLTextAreaElement>('textarea[name="chat-message"]')?.focus();
            }}
            onMarkUnread={(target) => setUnread(target.id)}
            markedUnreadMessageId={unread}
            onQuote={(target, quote) => {
              setReply({ message: target, quote });
              document.querySelector<HTMLTextAreaElement>('textarea[name="chat-message"]')?.focus();
            }}
            onReact={react}
            onJumpToMessage={noop}
            onOpenPeerMessages={noop}
            memberName={() => BOT.name}
            peerBot={() => BOT}
            onRefresh={resolved}
            onBotChanged={resolved}
            onAddRoutine={noop}
            voiceReady={false}
            speakingMessageId={null}
            onSpeak={noop}
            onOpenComputer={noop}
            onReleaseComputer={async () => {}}
          />
        </KoalaCheckProvider>
        <form
          className="group relative z-30 flex flex-col gap-1 px-3 pb-4"
          onSubmit={(event) => event.preventDefault()}
        >
          {reply ? (
            <p data-testid="fixture-reply" className="truncate text-body-sm text-muted-foreground">
              {reply.quote ? `Rispondi citando: ${reply.quote}` : `Rispondi a ${reply.message.id}`}
            </p>
          ) : null}
          {/* As the real field: taller while it has the focus, so the chat above it gets shorter. */}
          <div
            data-testid="fixture-composer-tools"
            className="hidden h-[72px] rounded-[22px] bg-muted group-focus-within:block"
          />
          <textarea
            name="chat-message"
            rows={1}
            aria-label="Messaggio"
            placeholder="Scrivi a Lia"
            className="w-full resize-none rounded-[22px] bg-muted px-4 py-2.5 text-body-lg"
          />
        </form>
      </KoalaChatViewport>
    </div>
  );
}

void bootstrapI18n("it").then(() => {
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <Fixture />
      </I18nProvider>
    </QueryClientProvider>,
  );
});
