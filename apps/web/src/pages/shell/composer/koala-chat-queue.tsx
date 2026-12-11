import { useLingui } from "@lingui/react/macro";
import type { ThreadSnapshot } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import { activeThreadRuns, isRunWorking, serializeComposerPrompt } from "@rakazo/core";
import { Button } from "@rakazo/ui-web";
import { ArrowUp, CircleAlert, File as FileIcon, Paperclip, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  readComposerDraft,
  readComposerDraftBindings,
  replaceComposerDraft,
} from "../../../lib/composer/composer-draft";
import type { ChatQueueStore, QueuedChatMessage } from "../../../lib/composer/koala-chat-queue";
import { chatQueueKey, chatQueueStore } from "../../../lib/composer/koala-chat-queue";
import { usePageSession } from "../../../lib/pages/pages";
import { queryClient, spaceQueries } from "../../../lib/query/query";
import { selectedSpaceId } from "../../../lib/query/rpc";
import type { PendingAttachment } from "../chat/chat-shared";

/** How `sendMessage` sends a queued message: to its own chat, with its own files, and nothing armed since. */
export type KoalaQueuedSend = {
  botId?: string;
  groupId?: string;
  threadId?: string;
  attachments: PendingAttachment[];
  armed: { target: null; quotes: readonly never[] };
  /** The model cannot see its pictures: the message's row asks whether to send them as files. */
  onImageConfirmation: () => void;
};

/** What the queue needs from `useComposerActions`. */
export type KoalaQueueComposer = {
  sendMessage: (
    text: string,
    mentions: ComposerMention[],
    clientNonce: string,
    imageHandling?: "file",
    koala?: KoalaQueuedSend,
  ) => Promise<boolean>;
  sending: boolean;
  activePendingAttachments: PendingAttachment[];
  removeAttachment: (attachment: PendingAttachment) => void;
  onAttachmentPick: (files: readonly File[], koalaAll?: true) => boolean;
  replyTarget: unknown;
};

const NONE: readonly QueuedChatMessage[] = [];
const NOTHING_ARMED = { target: null, quotes: [] } as const;
const noDockState = { page: null };
const noDock = { subscribe: () => () => {}, get: () => noDockState };

/** The chat's bot is working on a turn; a card waiting on the person is not, its answer goes now. */
function chatTurnRunning(snapshot: ThreadSnapshot | null) {
  return activeThreadRuns(snapshot).some((run) => isRunWorking(run.status));
}

/**
 * Messages written while the bot answers wait here, on this device, and go when its turn ends:
 * all together, as the original folds every message that lands during a run into that run. Send
 * now delivers one at once, into the running turn. Only the chat on screen sends its queue, each
 * message to the chat, thread and space it was written in, and only once that chat's snapshot is
 * the live one rather than the cached first frame.
 */
export function useKoalaChatQueue({
  composer,
  userId,
  draftKey,
  chat,
  threadId,
  snapshot,
  teaching,
  store = chatQueueStore(),
}: {
  composer: KoalaQueueComposer;
  userId: string | undefined;
  /** The composer's draft key: one bot thread or one group. */
  draftKey: string;
  chat: { botId: string } | { groupId: string } | null;
  threadId: string | undefined;
  snapshot: ThreadSnapshot | null;
  /** Teaching a skill: nothing leaves the queue until it stops. */
  teaching: boolean;
  store?: ChatQueueStore;
}) {
  const key = userId ? chatQueueKey(userId, draftKey) : null;
  const subscribe = useCallback(
    (listener: () => void) => (key ? store.subscribe(key, listener) : () => {}),
    [key, store],
  );
  const items = useSyncExternalStore(subscribe, () => (key ? store.read(key) : NONE));
  const dock = usePageSession()?.dock ?? noDock;
  const pageOpen = useSyncExternalStore(dock.subscribe, () => dock.get().page !== null);
  // The Shell's space is fixed while it is mounted, and so is this one.
  const [spaceId] = useState(selectedSpaceId);
  // The snapshot shown belongs to this chat, so its runs say whether this bot is working.
  const ready = Boolean(chat && snapshot && threadId && snapshot.threadId === threadId);
  // Reopening a chat paints its last snapshot from the cache until the live one arrives.
  const cachedFrame =
    ready &&
    snapshot ===
      queryClient.getQueryData(
        spaceQueries(userId ?? null, spaceId).threads.get.queryKey({ input: chat! }),
      );
  const running = ready && chatTurnRunning(snapshot);
  const target = userId && chat && threadId ? { userId, spaceId, threadId, ...chat } : null;
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const latest = useRef({ composer, key, items, running, pageOpen, target, teaching });
  latest.current = { composer, key, items, running, pageOpen, target, teaching };
  // Once a turn ends the whole queue goes, even after its first send starts the next turn.
  const batch = useRef<string | null>(null);

  const deliver = useCallback(
    async (message: QueuedChatMessage, imageHandling?: "file") => {
      const { key, teaching, target } = latest.current;
      if (!key || teaching || inFlight.current || latest.current.composer.sending) return;
      if (!sameChat(message, target)) return;
      inFlight.current = message.id;
      setSendingId(message.id);
      setConfirmingId(null);
      let confirmation = false;
      try {
        const claimed = await store.claim(key, message.id);
        if (!claimed) return;
        let outcome: "sent" | "failed" | "released" = "released";
        try {
          // A send that began while the claim was taken would refuse this one unseen.
          if (latest.current.composer.sending) return;
          const { botId, groupId, threadId } = claimed.message.target;
          const accepted = await latest.current.composer.sendMessage(
            claimed.message.text,
            claimed.message.mentions,
            claimed.message.id,
            imageHandling,
            {
              botId,
              groupId,
              threadId,
              attachments: claimed.files.map((file, index) => ({
                id: `${claimed.message.id}:${index}`,
                threadKey: draftKey,
                file,
              })),
              armed: NOTHING_ARMED,
              onImageConfirmation: () => {
                confirmation = true;
              },
            },
          );
          outcome = accepted ? "sent" : "failed";
        } catch {
          outcome = "failed";
        } finally {
          // The composer's error strip says why; the message keeps its place and the queue waits.
          await store.settle(key, message.id, outcome);
        }
      } finally {
        inFlight.current = null;
        setSendingId(null);
        if (confirmation) setConfirmingId(message.id);
      }
    },
    [draftKey, store],
  );

  useEffect(() => {
    if (!key || !ready || cachedFrame || teaching || sendingId || composer.sending) return;
    const head = items[0];
    if (!head || store.claimed(head)) return;
    if (
      head.failed ||
      store.files(head).state !== "ready" ||
      !sameChat(head, latest.current.target)
    ) {
      batch.current = null;
      return;
    }
    if (running && batch.current !== key) return;
    batch.current = key;
    void deliver(head);
  }, [
    key,
    ready,
    cachedFrame,
    teaching,
    running,
    items,
    sendingId,
    composer.sending,
    deliver,
    store,
  ]);

  /** The composer's send: while the bot works, or behind earlier queued words, it queues. */
  const send = useCallback(
    async (
      text: string,
      mentions: ComposerMention[],
      clientNonce: string,
      imageHandling?: "file",
    ) => {
      const { composer, key, items, running, pageOpen, target } = latest.current;
      const draft = readComposerDraft(draftKey);
      // A skill, a reply, an open page, a group or routine mention, or a file resend shape the
      // send at the moment it goes.
      const plain =
        !imageHandling &&
        !pageOpen &&
        !composer.replyTarget &&
        !mentions.some((mention) => mention.kind === "group" || mention.kind === "routine") &&
        serializeComposerPrompt(draft, null) === text;
      if (!key || !target || !plain || (!running && !items.length))
        return imageHandling
          ? composer.sendMessage(text, mentions, clientNonce, imageHandling)
          : composer.sendMessage(text, mentions, clientNonce);
      // The files leave the composer now, before the queue's lock, so a message sent right after
      // this one cannot carry them too.
      const attachments = composer.activePendingAttachments;
      for (const attachment of attachments) composer.removeAttachment(attachment);
      await store.enqueue(
        key,
        {
          id: clientNonce,
          text,
          mentions,
          draft,
          bindings: readComposerDraftBindings(draftKey),
          target,
        },
        attachments.map((attachment) => attachment.file),
      );
      return true;
    },
    [draftKey, store],
  );

  /**
   * Edit puts the words, chips and files back in the composer, ahead of any draft there. When the
   * composer cannot take all the files the message stays queued, and the composer says why.
   */
  const edit = useCallback(
    async (message: QueuedChatMessage) => {
      const { key } = latest.current;
      if (!key) return;
      const taken = await store.take(
        key,
        message.id,
        (_, files) => !files.length || latest.current.composer.onAttachmentPick(files, true),
      );
      if (!taken) return;
      const current = readComposerDraft(draftKey);
      const offset = taken.message.draft.length + 1;
      replaceComposerDraft(
        draftKey,
        current ? `${taken.message.draft}\n${current}` : taken.message.draft,
        [
          ...taken.message.bindings,
          ...readComposerDraftBindings(draftKey).map((binding) => ({
            ...binding,
            start: binding.start + offset,
            end: binding.end + offset,
          })),
        ],
      );
      document.querySelector<HTMLTextAreaElement>('textarea[name="chat-message"]')?.focus();
    },
    [draftKey, store],
  );

  const remove = useCallback(
    async (message: QueuedChatMessage) => {
      const { key } = latest.current;
      if (key) await store.remove(key, message.id);
    },
    [store],
  );

  /** "Send as file" answers the model's picture question for the message that raised it. */
  const sendAsFile = useCallback(
    (message: QueuedChatMessage) => deliver(message, "file"),
    [deliver],
  );

  return {
    items,
    store,
    sendingId,
    confirmingId,
    send,
    edit,
    remove,
    sendNow: deliver,
    sendAsFile,
  };
}

/** The message was written in this chat, thread and space, by the person signed in. */
function sameChat(
  message: QueuedChatMessage,
  here:
    | ({ userId: string; spaceId: string | null; threadId: string } & (
        | { botId: string }
        | { groupId: string }
      ))
    | null,
) {
  const there = message.target;
  return (
    here !== null &&
    there.userId === here.userId &&
    there.spaceId === here.spaceId &&
    there.threadId === here.threadId &&
    there.botId === ("botId" in here ? here.botId : undefined) &&
    there.groupId === ("groupId" in here ? here.groupId : undefined)
  );
}

/** The queue above the composer: each message with Edit, Send now and Delete. */
export function KoalaChatQueue({
  queue,
  disabled,
}: {
  queue: ReturnType<typeof useKoalaChatQueue>;
  disabled: boolean;
}) {
  const { t } = useLingui();
  if (!queue.items.length) return null;
  return (
    <section
      aria-label={t`Queued messages`}
      data-testid="koala-chat-queue"
      className="pointer-events-auto relative z-30 px-3 pb-2 md:px-[max(1.5rem,calc((100%_-_60rem)/2))]"
    >
      <ol className="flex flex-col gap-0.5 rounded-[18px] border border-border bg-background p-1 dark:bg-card">
        {queue.items.map((message) => {
          const sending = queue.sendingId === message.id || queue.store.claimed(message);
          const files = queue.store.files(message).state;
          const count = message.attachmentNames.length;
          const words = message.draft.trim() || message.attachmentNames.join(", ");
          return (
            <li
              key={message.id}
              data-testid="koala-queued-message"
              className="flex min-w-0 items-center gap-1.5 rounded-xl py-0.5 ps-3 pe-0.5"
            >
              <span className="min-w-0 flex-1 truncate text-body-sm text-foreground" dir="auto">
                {words}
              </span>
              {count ? (
                <span
                  role="img"
                  className="flex shrink-0 items-center gap-0.5 text-caption text-muted-foreground"
                  aria-label={t`Attachments: ${count}`}
                  title={message.attachmentNames.join(", ")}
                >
                  <Paperclip size={12} strokeWidth={1.75} aria-hidden />
                  {count}
                </span>
              ) : null}
              {sending ? (
                <span className="shrink-0 text-caption text-muted-foreground">{t`Sending…`}</span>
              ) : files === "lost" ? (
                <span className="shrink-0 text-caption text-warning">{t`Attach the files again`}</span>
              ) : files === "elsewhere" ? (
                <span className="shrink-0 text-caption text-muted-foreground">{t`In another tab`}</span>
              ) : message.failed ? (
                <span className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
                  <CircleAlert size={12} strokeWidth={2} className="text-destructive" aria-hidden />
                  {t`Not sent`}
                </span>
              ) : null}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t`Edit`}
                title={t`Edit`}
                disabled={sending || files === "elsewhere"}
                onClick={() => void queue.edit(message)}
                className="shrink-0 rounded-full text-muted-foreground"
              >
                <Pencil size={14} strokeWidth={1.75} />
              </Button>
              {queue.confirmingId === message.id ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t`Send as file`}
                  title={t`The bot can use the file but won't see the picture.`}
                  disabled={disabled || queue.sendingId !== null || sending || files !== "ready"}
                  onClick={() => void queue.sendAsFile(message)}
                  className="shrink-0 rounded-full text-muted-foreground"
                >
                  <FileIcon size={14} strokeWidth={1.75} />
                  <span className="hidden sm:inline">{t`Send as file`}</span>
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t`Send now`}
                  title={t`Send now`}
                  disabled={disabled || queue.sendingId !== null || sending || files !== "ready"}
                  onClick={() => void queue.sendNow(message)}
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
                onClick={() => void queue.remove(message)}
                className="shrink-0 rounded-full text-muted-foreground"
              >
                <X size={14} strokeWidth={1.75} />
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
