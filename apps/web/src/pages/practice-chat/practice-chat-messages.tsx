import { Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaDataLevel,
  KoalaPracticeChatDto,
  KoalaPracticeMessageDto,
} from "@rakazo/contracts";
import { KOALA_DEFAULT_DATA_LEVEL } from "@rakazo/contracts";
import { BotAvatar, Button, toast } from "@rakazo/ui-web";
import { ArrowUp, FileText, Paperclip } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";
import { KoalaLevelSelect } from "../shell/composer/koala-level-select";
import type { PracticeChatTarget } from "./PracticeChat";
import { PracticeLevelBadge } from "./practice-chat-level";
import { PracticeConnectModel } from "./practice-chat-model";
import { downloadPracticeFile, readFileBase64, usePracticeTime } from "./practice-chat-util";

/** Koala fork, chat di pratica, blocco E: the conversation and the box to write in. */
export function PracticeChatMessages({
  rpc,
  target,
  chat,
  messages,
  onChanged,
}: {
  rpc: RpcClient;
  target: PracticeChatTarget;
  chat: KoalaPracticeChatDto;
  messages: KoalaPracticeMessageDto[];
  onChanged: () => void;
}) {
  const { t } = useLingui();
  const [text, setText] = useState("");
  const [askAgent, setAskAgent] = useState(false);
  // Livelli: whoever uploads chooses; the menu starts from Privato.
  const [level, setLevel] = useState<KoalaDataLevel>(KOALA_DEFAULT_DATA_LEVEL);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ status: string; detail: string | null } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const archived = chat.status !== "open";
  useEffect(() => end.current?.scrollIntoView?.({ block: "end" }), [messages.length]);
  const send = () => {
    const body = text.trim();
    if (!body || pending) return;
    setPending(true);
    void rpc.practiceChat
      .send({ ...target, text: body, askAgent: Boolean(chat.agent && askAgent) })
      .then((result) => {
        setText("");
        setNotice(result.agent && result.agent.status !== "answered" ? result.agent : null);
        onChanged();
      })
      .catch(() => toast.error(t`Could not send the message.`))
      .finally(() => setPending(false));
  };
  const attach = (chosen: File | undefined) => {
    if (!chosen) return;
    setPending(true);
    void readFileBase64(chosen)
      .then((contentBase64) =>
        rpc.practiceChat.upload({
          ...target,
          fileName: chosen.name,
          mimeType: chosen.type || "application/octet-stream",
          contentBase64,
          text: text.trim() || undefined,
          level,
        }),
      )
      .then(() => {
        setText("");
        onChanged();
        toast.success(t`Document shared in the practice`);
      })
      .catch(() => toast.error(t`Could not share the document.`))
      .finally(() => {
        setPending(false);
        if (file.current) file.current.value = "";
      });
  };
  return (
    <>
      <div className="min-h-0 flex-1 overflow-auto px-4 py-4" aria-live="polite">
        {messages.length ? (
          <ul className="mx-auto flex max-w-3xl flex-col gap-3" aria-label={t`Messages`}>
            {messages.map((message) => (
              <li key={message.id}>
                <MessageBubble rpc={rpc} target={target} message={message} agent={chat.agent} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-10 text-center">
            <p className="font-medium">
              <Trans>The chat of this practice is empty</Trans>
            </p>
            <p className="text-body-sm text-muted-foreground">
              <Trans>
                Only the company people of the practice, the owner and the invited accountant read
                it.
              </Trans>
            </p>
          </div>
        )}
        <div ref={end} />
      </div>
      {notice ? (
        <div
          className="mx-4 mb-2 flex flex-col gap-3 rounded-xl border bg-muted/40 p-3"
          role="status"
        >
          <p className="text-body-sm">{notice.detail}</p>
          {notice.status === "no_model" && chat.side === "consultant" ? (
            <PracticeConnectModel rpc={rpc} onConnected={() => setNotice(null)} />
          ) : null}
        </div>
      ) : null}
      {archived ? (
        <p className="border-t px-4 py-3 text-body-sm text-muted-foreground">
          <Trans>The practice is archived: the chat can be read, not written.</Trans>
        </p>
      ) : (
        <form
          className="flex flex-col gap-2 border-t px-4 py-3"
          aria-label={t`Write in the chat`}
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <textarea
            className="min-h-[44px] w-full resize-none rounded-xl border bg-background px-3 py-2 text-body"
            rows={2}
            maxLength={4000}
            value={text}
            placeholder={t`Write a message`}
            aria-label={t`Message`}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={file}
              type="file"
              className="hidden"
              aria-label={t`Document to share`}
              onChange={(event) => attach(event.target.files?.[0])}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              aria-label={t`Share a document`}
              onClick={() => file.current?.click()}
            >
              <Paperclip size={16} />
              <span className="hidden sm:inline">
                <Trans>Share a document</Trans>
              </span>
            </Button>
            <KoalaLevelSelect value={level} onChange={setLevel} disabled={pending} />
            {chat.agent ? (
              <label className="flex items-center gap-2 text-body-sm">
                <input
                  type="checkbox"
                  checked={askAgent}
                  onChange={(event) => setAskAgent(event.target.checked)}
                />
                {t`Ask ${chat.agent.name}`}
              </label>
            ) : null}
            <span className="flex-1" />
            <Button type="submit" size="sm" disabled={pending || !text.trim()}>
              <ArrowUp size={16} />
              <Trans>Send</Trans>
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

function MessageBubble({
  rpc,
  target,
  message,
  agent: card,
}: {
  rpc: RpcClient;
  target: PracticeChatTarget;
  message: KoalaPracticeMessageDto;
  /** The chat's agent today: its colour and koala draw its answers. */
  agent: KoalaPracticeChatDto["agent"];
}) {
  const { t } = useLingui();
  const time = usePracticeTime();
  const agent = message.kind === "agent";
  const side = message.side === "consultant" ? t`Accountant` : t`Company`;
  const who = agent
    ? t`${message.agentName ?? "Agente"}, for ${message.authorName}`
    : `${message.authorName} · ${side}`;
  return (
    <article className={`flex gap-2 ${message.mine ? "flex-row-reverse" : ""}`} aria-label={who}>
      {agent ? (
        <BotAvatar
          identity={message.agentName ?? "Agente"}
          color={card?.color ?? "ink"}
          koalaAppearance={(card?.koalaAppearance as never) ?? undefined}
          size={28}
        />
      ) : (
        <span
          aria-hidden="true"
          className={`grid size-7 shrink-0 place-items-center rounded-full text-label ${message.side === "consultant" ? "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" : "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100"}`}
        >
          {message.authorName.slice(0, 1).toLocaleUpperCase("it")}
        </span>
      )}
      <div className={`flex max-w-[80%] flex-col gap-1 ${message.mine ? "items-end" : ""}`}>
        <span className="text-label text-muted-foreground">
          {who} · <time dateTime={message.createdAt}>{time(message.createdAt)}</time>
        </span>
        <div
          className={`whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-body ${message.mine ? "bg-primary text-primary-foreground" : agent ? "border bg-muted/40" : "bg-muted"}`}
        >
          {message.text}
        </div>
        {message.document ? (
          <button
            type="button"
            className="flex min-w-0 max-w-full items-center gap-2 rounded-xl border px-3 py-2 text-body-sm hover:bg-muted"
            onClick={() =>
              void downloadPracticeFile(rpc, target, message.document!.versionId).catch(() =>
                toast.error(t`The document is not available.`),
              )
            }
          >
            <FileText size={16} className="shrink-0" />
            <span className="min-w-0 truncate">{message.document.fileName}</span>
            <span className="hidden shrink-0 text-muted-foreground sm:inline">
              {t`version ${message.document.version}`}
            </span>
            <PracticeLevelBadge level={message.document.level} />
          </button>
        ) : null}
        {agent && message.citations.length ? (
          <span className="text-label text-muted-foreground">
            {message.citations.length === 1
              ? t`Based on 1 passage of the practice`
              : t`Based on ${message.citations.length} passages of the practice`}
          </span>
        ) : null}
      </div>
    </article>
  );
}
