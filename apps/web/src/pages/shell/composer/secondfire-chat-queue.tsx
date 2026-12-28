import { useLingui } from "@lingui/react/macro";
import type {
  ChatQueueAction,
  ChatQueueCard,
  ChatQueueSubmitInput,
  ChatQueueSubmitOutput,
  ChatQueueView,
  ThreadSnapshot,
} from "@secondfire/contracts";
import type { ComposerMention } from "@secondfire/core";
import { activeThreadRuns, isRunWorking, serializeComposerPrompt } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";
import { SecondfirePreferencesContext } from "@secondfire/secondfire-brand/preferences";
import { Button, Textarea, toast } from "@secondfire/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  CircleAlert,
  File as FileIcon,
  GripVertical,
  Paperclip,
  Pencil,
  X,
} from "lucide-react";
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readComposerDraft } from "../../../lib/composer/composer-draft";
import type { ChatQueueChat } from "../../../lib/composer/secondfire-chat-queue";
import {
  CHAT_QUEUE_QUERY,
  chatQueueApi,
  migrateTabQueues,
} from "../../../lib/composer/secondfire-chat-queue";
import { usePageSession } from "../../../lib/pages/pages";
import { selectedSpaceId } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";
import { useEventListener } from "../../../lib/use-event-listener";

type ChatQueueSent = Extract<ChatQueueSubmitOutput, { queued: false }>["sent"];

/** How `sendMessage` hands a plain send to the queue's route instead of `threads.send`. */
export type SecondfireQueueSubmit = {
  /** The bot is idle and nothing waits, so the server sends it: the chat shows the words at once. */
  showAtOnce: boolean;
  /** Undefined when the server queued the message. */
  submit: (payload: ChatQueueSubmitInput) => Promise<ChatQueueSent | undefined>;
};

/** What the queue needs from `useComposerActions`. */
type SecondfireQueueComposer = {
  sendMessage: (
    text: string,
    mentions: ComposerMention[],
    clientNonce: string,
    imageHandling?: "file",
    secondfire?: SecondfireQueueSubmit,
  ) => Promise<boolean>;
  replyTarget: unknown;
};

/** Cmd or Ctrl+Enter this recently turned the send that followed into the other choice. */
const ALTERNATE_MS = 1000;
const noDockState = { page: null };
const noDock = { subscribe: () => () => {}, get: () => noDockState };

/**
 * The person's queue for the chat on screen, kept on the server (docs/secondfire/chat-send-queue.md):
 * every tab and the desktop app show the same cards, and the server sends them one per turn. A plain send goes to the queue's route, which hands an idle bot the message at once;
 * the setting chooses whether a send while the bot works waits or goes into the running turn.
 * Where Enter sends, Cmd or Ctrl+Enter does the other; where Enter writes a new line, Cmd or
 * Ctrl+Enter is the send itself and follows the setting.
 */
export function useSecondfireChatQueue({
  composer,
  chat,
  draftKey,
  threadId,
  snapshot,
  enterToSend,
  disabled = false,
}: {
  composer: SecondfireQueueComposer;
  chat: ChatQueueChat | null;
  /** The composer's draft key: one bot thread or one group. */
  draftKey: string;
  /** The thread the composer shows, which a bot may move between its shared and private chats. */
  threadId: string | undefined;
  snapshot: ThreadSnapshot | null;
  enterToSend: boolean;
  /** Disables queue reads, actions, drain, shortcut, and submit (e.g. on restricted web alias). */
  disabled?: boolean;
}) {
  const { t } = useLingui();
  // The Shell's space is fixed while it is mounted, and so is this one.
  const [spaceId] = useState(selectedSpaceId);
  useEffect(() => {
    void bestEffort("migrate legacy chat queues", migrateTabQueues());
  }, []);
  const chatSend = useContext(SecondfirePreferencesContext)?.data?.chatSend ?? "queue";
  const queryClient = useQueryClient();
  const chatId = chat ? ("botId" in chat ? `bot:${chat.botId}` : `group:${chat.groupId}`) : null;
  // The Shell's one notification stream re-reads it on the `chatQueue` signal (space-changes.ts).
  const queryKey = [CHAT_QUEUE_QUERY, spaceId, chatId];
  const { data: view, refetch } = useQuery({
    queryKey,
    queryFn: ({ signal }) => chatQueueApi.read(chat!, signal),
    enabled: !disabled && chat !== null,
    retry: false,
    refetchOnWindowFocus: "always",
  });
  const dock = usePageSession()?.dock ?? noDock;
  const pageOpen = useSyncExternalStore(dock.subscribe, () => dock.get().page !== null);
  const shown =
    snapshot &&
    chat &&
    ("botId" in chat ? snapshot.botId === chat.botId : snapshot.groupId === chat.groupId);
  const working = shown
    ? activeThreadRuns(snapshot).some((run) => isRunWorking(run.status))
    : false;
  const latest = useRef({ composer, chat, chatSend, pageOpen, view, working, queryKey, threadId });
  latest.current = { composer, chat, chatSend, pageOpen, view, working, queryKey, threadId };

  /**
   * Whether a queue the server answered with is the one on screen: of the thread the composer
   * shows, and of the queue already shown. An answer that comes back after the bot moved to
   * another thread never replaces that thread's queue.
   */
  const shows = useCallback(
    (queryKey: unknown[], queueThreadId: string) => {
      const composerThread = latest.current.threadId;
      const cached = queryClient.getQueryData<ChatQueueView>(queryKey)?.threadId;
      return (
        (!composerThread || composerThread === queueThreadId) &&
        (!cached || cached === queueThreadId)
      );
    },
    [queryClient],
  );
  /** A change to the queue of the chat on screen when the person acted. */
  const change = useCallback(
    async (action: ChatQueueAction) => {
      if (disabled) return undefined;
      const at = onScreen(latest.current);
      if (!at) return undefined;
      try {
        const result = await chatQueueApi.change(at.chat, {
          ...action,
          ...(at.threadId ? { expectedThreadId: at.threadId } : {}),
        });
        if (shows(at.queryKey, result.queue.threadId))
          queryClient.setQueryData(at.queryKey, result.queue);
        else void queryClient.invalidateQueries({ queryKey: at.queryKey });
        return result;
      } catch (error) {
        toast.error(errorText(error, t`Could not change the queue`));
        void queryClient.invalidateQueries({ queryKey: at.queryKey });
        return undefined;
      }
    },
    [disabled, queryClient, shows, t],
  );

  // The server sends the next card when a turn ends; the chat on screen asks too, so a queue
  // whose follower was lost with a restart still moves.
  const wasWorking = useRef(working);
  useEffect(() => {
    const ended = wasWorking.current && !working;
    wasWorking.current = working;
    if (disabled || !ended) return;
    const { view } = latest.current;
    if (view?.cards.length && !view.paused && !view.asking) void change({ action: "drain" });
    else void refetch();
  }, [disabled, working, change, refetch]);

  const alternateAt = useRef(Number.NEGATIVE_INFINITY);
  useEventListener(
    typeof document === "undefined" || disabled ? null : document,
    "keydown",
    (event) => {
      if (!(event.target instanceof HTMLTextAreaElement) || event.target.name !== "chat-message")
        return;
      alternateAt.current =
        enterToSend && event.key === "Enter" && (event.metaKey || event.ctrlKey)
          ? performance.now()
          : Number.NEGATIVE_INFINITY;
    },
    true,
  );

  /** The composer's send: a plain one goes through the queue's route unless the person chose otherwise. */
  const send = useCallback(
    async (
      text: string,
      mentions: ComposerMention[],
      clientNonce: string,
      imageHandling?: "file",
    ) => {
      const alternate = performance.now() - alternateAt.current < ALTERNATE_MS;
      alternateAt.current = Number.NEGATIVE_INFINITY;
      const { composer, chat, chatSend, pageOpen, view, working, queryKey } = latest.current;
      const at = onScreen(latest.current);
      // A skill, a reply, an open page, a group or routine mention, or a file resend shape the
      // send at the moment it goes, so they go as in the original.
      const plain =
        !imageHandling &&
        !pageOpen &&
        !composer.replyTarget &&
        !mentions.some((mention) => mention.kind === "group" || mention.kind === "routine") &&
        serializeComposerPrompt(readComposerDraft(draftKey), []) === text;
      if (disabled || !chat || !plain || (chatSend === "queue") === alternate) {
        const sent = await (imageHandling
          ? composer.sendMessage(text, mentions, clientNonce, imageHandling)
          : composer.sendMessage(text, mentions, clientNonce));
        // The server clears the pause where the message landed; the paused queue reads it again.
        if (!disabled && sent && at && view?.paused)
          void queryClient.invalidateQueries({ queryKey: at.queryKey });
        return sent;
      }
      return composer.sendMessage(text, mentions, clientNonce, undefined, {
        showAtOnce: !working && !view?.cards.length,
        submit: async (payload) => {
          const result = await chatQueueApi.submit({
            ...(payload.groupId ? { groupId: payload.groupId } : { botId: payload.botId }),
            clientNonce: payload.clientNonce,
            text: payload.text,
            mentions: payload.mentions,
            artifactIds: payload.artifactIds,
            expectedThreadId: payload.expectedThreadId,
          });
          if (!result.queued) return result.sent;
          if (shows(queryKey, result.queue.threadId))
            queryClient.setQueryData(queryKey, result.queue);
          else void queryClient.invalidateQueries({ queryKey });
          return undefined;
        },
      });
    },
    [disabled, draftKey, queryClient, shows],
  );

  const shownThread = threadId ?? view?.threadId;
  return { view, chatId, change, send, shows, queryKey, shownThread };
}

/** The chat whose queue a change is for, with the thread its client shows. */
type QueueOnScreen = { chat: ChatQueueChat; queryKey: unknown[]; threadId: string | undefined };

function onScreen(latest: {
  chat: ChatQueueChat | null;
  queryKey: unknown[];
  view: { threadId: string } | undefined;
}): QueueOnScreen | null {
  const { chat, queryKey, view } = latest;
  return chat ? { chat, queryKey, threadId: view?.threadId } : null;
}

/** The chat a `chatId` names. */
function chatOfId(chatId: string): ChatQueueChat {
  const [kind, id = ""] = chatId.split(":");
  return kind === "group" ? { groupId: id } : { botId: id };
}

/** Ends an edit in a chat no longer on screen, so its lease stops holding that queue. */
function letGo(chatId: string, edit: { id: string; lease: string; threadId: string }) {
  // A cancel that fails leaves the lease to expire on its own.
  void bestEffort(
    "end a queued message's edit",
    chatQueueApi.change(chatOfId(chatId), {
      action: "edit-cancel",
      id: edit.id,
      lease: edit.lease,
      expectedThreadId: edit.threadId,
    }),
  );
}

type Queue = ReturnType<typeof useSecondfireChatQueue>;

/** The queue above the composer: its state, and each card with its own actions. */
export function SecondfireChatQueue({ queue, disabled }: { queue: Queue; disabled: boolean }) {
  const { t } = useLingui();
  const [editing, setEditing] = useState<{
    id: string;
    lease: string;
    text: string;
    threadId: string;
  } | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const { view, chatId, change, shows, queryKey, shownThread } = queue;
  const cards = view?.cards ?? [];
  const openEdit = useRef(editing);
  openEdit.current = editing;
  const starting = useRef(false);
  // The queue on screen is one chat's thread, the one the composer shows: the same bot moving to
  // another thread is another queue.
  const shownQueue = chatId && shownThread ? `${chatId}|${shownThread}` : null;
  const shown = useRef<string | null>(null);
  // Another queue, or leaving the chats, ends an edit here, so its lease stops holding the queue.
  useEffect(() => {
    shown.current = shownQueue;
    return () => {
      shown.current = null;
      const edit = openEdit.current;
      setEditing(null);
      if (edit && chatId) letGo(chatId, edit);
    };
  }, [chatId, shownQueue]);
  // Clear queue, another tab, or the bot's other thread arriving first can take the card under
  // edit off the list: its lease, should it still hold the card, stops holding that queue.
  const editedGone = Boolean(view && editing && !cards.some((card) => card.id === editing.id));
  useEffect(() => {
    if (!editedGone) return;
    const edit = openEdit.current;
    setEditing(null);
    if (edit && chatId) letGo(chatId, edit);
  }, [editedGone, chatId]);
  if (!view || !cards.length) return null;
  const status = view.asking
    ? t`Waiting for your answer`
    : view.paused === "stopped"
      ? t`Paused because you stopped the bot`
      : view.paused === "failed"
        ? t`Paused because the last turn failed`
        : t`Queued`;
  const move = (id: string, before: string | null) => {
    if (id !== before) void change({ action: "move", id, before });
  };
  // One editor at a time, as in Orca: another card's Edit waits for this one's Save or Cancel,
  // so no lease is left holding the queue without an editor.
  const startEdit = async (card: ChatQueueCard) => {
    if (starting.current || openEdit.current) return;
    starting.current = true;
    const startedIn = chatId;
    const startedOn = shown.current;
    const result = await change({ action: "edit-start", id: card.id }).finally(() => {
      starting.current = false;
    });
    if (!result?.lease) return;
    const edit = { id: card.id, lease: result.lease, threadId: result.queue.threadId };
    // The person left that queue before the lease came back (another chat, or the composer moved
    // to another thread of the bot): the queue there must not stop.
    if (!startedIn || shown.current !== startedOn || !shows(queryKey, result.queue.threadId)) {
      if (startedIn) letGo(startedIn, edit);
      return;
    }
    // The words the server holds now: another device may have saved new ones meanwhile.
    const text = result.queue.cards.find((queued) => queued.id === card.id)?.text ?? card.text;
    setEditing({ ...edit, text });
  };
  /** Words to save: a card with files may lose its caption, one without may not. */
  const savable = (edit: NonNullable<typeof editing>) =>
    Boolean(edit.text.trim() || cards.find((card) => card.id === edit.id)?.files.length);
  const finishEdit = async (save: boolean) => {
    if (!editing || (save && !savable(editing))) return;
    const { id, lease, text } = editing;
    if (!save) {
      setEditing(null);
      await change({ action: "edit-cancel", id, lease });
      return;
    }
    // The editor stays, with the words, until the server keeps them.
    if (await change({ action: "edit-save", id, lease, text }))
      setEditing((current) => (current?.id === id ? null : current));
  };
  return (
    <section
      aria-label={t`Queued messages`}
      data-testid="koala-chat-queue"
      className="pointer-events-auto relative z-30 px-3 pb-2 md:px-[max(1.5rem,calc((100%_-_60rem)/2))]"
    >
      <div className="flex flex-col gap-0.5 rounded-[18px] border border-border bg-background p-1 dark:bg-card">
        <div className="flex min-w-0 items-center gap-1 ps-3 pe-0.5">
          <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">
            {status}
          </span>
          {view.paused && !view.asking ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={t`Resume`}
              disabled={disabled}
              onClick={() => void change({ action: "resume" })}
              className="shrink-0 rounded-full"
            >
              {t`Resume`}
            </Button>
          ) : null}
          {!view.busy && !view.asking && cards.length > 1 ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={t`Send all`}
              disabled={disabled || cards.some((card) => card.editing || card.state === "sending")}
              onClick={() => void change({ action: "send-all", ids: cards.map((card) => card.id) })}
              className="shrink-0 rounded-full"
            >
              {t`Send all`}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            aria-label={t`Clear queue`}
            onClick={() => void change({ action: "clear" })}
            className="shrink-0 rounded-full text-muted-foreground"
          >
            {t({ message: "Clear", context: "chat queue" })}
          </Button>
        </div>
        <ol className="flex flex-col gap-0.5">
          {cards.map((card, index) => {
            const mine = editing?.id === card.id;
            const sending = card.state === "sending";
            const count = card.files.length;
            const note =
              card.hold?.reason === "picture" && !card.hold.message
                ? t`The model can't see pictures`
                : card.hold
                  ? // The server's refusal, in the person's language where the app has the words.
                    errorText(
                      Object.assign(new Error(card.hold.message ?? ""), { code: card.hold.code }),
                      t`Not sent`,
                    )
                  : card.editing && !mine
                    ? t`Editing on another device`
                    : sending
                      ? t`Sending…`
                      : null;
            return (
              <li
                key={card.id}
                data-testid="koala-queued-message"
                draggable={!mine}
                onDragStart={() => setDragged(card.id)}
                onDragEnd={() => setDragged(null)}
                onDragOver={(event) => {
                  if (dragged) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (!dragged) return;
                  const from = cards.findIndex((other) => other.id === dragged);
                  move(dragged, from < index ? (cards[index + 1]?.id ?? null) : card.id);
                  setDragged(null);
                }}
                className="flex min-w-0 items-center gap-1.5 rounded-xl p-0.5"
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t`Drag to reorder`}
                  title={t`Drag to reorder`}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowUp" && index > 0) {
                      event.preventDefault();
                      move(card.id, cards[index - 1]!.id);
                    } else if (event.key === "ArrowDown" && index < cards.length - 1) {
                      event.preventDefault();
                      move(card.id, cards[index + 2]?.id ?? null);
                    }
                  }}
                  className="shrink-0 cursor-grab rounded-full text-muted-foreground"
                >
                  <GripVertical size={14} strokeWidth={1.75} />
                </Button>
                {mine ? (
                  <Textarea
                    aria-label={t`Edit queued message`}
                    value={editing.text}
                    rows={2}
                    autoFocus
                    dir="auto"
                    onFocus={(event) => {
                      const end = event.currentTarget.value.length;
                      event.currentTarget.setSelectionRange(end, end);
                    }}
                    onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") void finishEdit(false);
                      if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
                        void finishEdit(true);
                    }}
                    className="min-h-0 min-w-0 flex-1 text-body-sm"
                  />
                ) : (
                  <span
                    data-queue-text
                    className="min-w-0 flex-1 truncate text-body-sm text-foreground"
                    dir="auto"
                  >
                    {card.text.trim() || card.files.map((file) => file.name).join(", ")}
                  </span>
                )}
                {count ? (
                  <span
                    role="img"
                    className="flex shrink-0 items-center gap-0.5 text-caption text-muted-foreground"
                    aria-label={t`Attachments: ${count}`}
                    title={card.files.map((file) => file.name).join(", ")}
                  >
                    <Paperclip size={12} strokeWidth={1.75} aria-hidden />
                    {count}
                  </span>
                ) : null}
                {note && !mine ? (
                  <span className="flex min-w-0 shrink items-center gap-1 truncate text-caption text-muted-foreground">
                    {card.hold ? (
                      <CircleAlert
                        size={12}
                        strokeWidth={2}
                        className="shrink-0 text-destructive"
                        aria-hidden
                      />
                    ) : null}
                    {note}
                  </span>
                ) : null}
                {mine ? (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t`Save`}
                      disabled={!savable(editing)}
                      onClick={() => void finishEdit(true)}
                      className="shrink-0 rounded-full"
                    >
                      {t`Save`}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t`Cancel`}
                      onClick={() => void finishEdit(false)}
                      className="shrink-0 rounded-full text-muted-foreground"
                    >
                      {t`Cancel`}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t`Edit`}
                      title={t`Edit`}
                      disabled={sending || editing !== null}
                      onClick={() => void startEdit(card)}
                      className="shrink-0 rounded-full text-muted-foreground"
                    >
                      <Pencil size={14} strokeWidth={1.75} />
                    </Button>
                    {card.hold?.reason === "picture" ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t`Send as file`}
                        title={t`The bot can use the file but won't see the picture.`}
                        disabled={disabled || sending}
                        onClick={() => void change({ action: "send-as-file", id: card.id })}
                        className="shrink-0 rounded-full text-muted-foreground"
                      >
                        <FileIcon size={14} strokeWidth={1.75} />
                        <span className="hidden sm:inline">{t`Send as file`}</span>
                      </Button>
                    ) : null}
                    {/* Sending the same picture again helps only when the model may see it. */}
                    {card.hold?.reason === "picture" && !card.hold.message ? null : (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t`Send now`}
                        title={t`Send now`}
                        disabled={disabled || sending}
                        onClick={() => void change({ action: "send-now", id: card.id })}
                        className="shrink-0 rounded-full text-muted-foreground"
                      >
                        <ArrowUp size={14} strokeWidth={2} />
                        {/* A phone keeps the arrow alone, so the words keep their room. */}
                        <span className="hidden sm:inline">{t`Send now`}</span>
                      </Button>
                    )}
                    <Button
                      variant="destructive-ghost"
                      size="icon-sm"
                      aria-label={t`Delete`}
                      title={t`Delete`}
                      disabled={sending}
                      onClick={() => void change({ action: "delete", id: card.id })}
                      className="shrink-0 rounded-full text-muted-foreground"
                    >
                      <X size={14} strokeWidth={1.75} />
                    </Button>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
