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
import { chatQueueKey, chatQueueStore, isFirstFrame } from "../../../lib/composer/koala-chat-queue";
import { usePageSession } from "../../../lib/pages/pages";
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
 * Messages written while the bot answers wait here, in this tab, and go when its turn ends:
 * all together, as the original folds every message that lands during a run into that run. Send
 * now delivers one at once, into the running turn. Only the chat on screen sends its queue, each
 * message to the chat, thread and space it was written in, and only once that chat's snapshot is
 * the live one rather than the first frame painted from memory.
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
  // The Shell's space is fixed while it is mounted, and so is this one.
  const [spaceId] = useState(selectedSpaceId);
  const key = userId ? chatQueueKey(userId, spaceId, draftKey) : null;
  useEffect(() => {
    if (userId) store.signedIn(userId);
  }, [userId, store]);
  const subscribe = useCallback(
    (listener: () => void) => (key ? store.subscribe(key, listener) : () => {}),
    [key, store],
  );
  const items = useSyncExternalStore(subscribe, () => (key ? store.read(key) : NONE));
  const dock = usePageSession()?.dock ?? noDock;
  const pageOpen = useSyncExternalStore(dock.subscribe, () => dock.get().page !== null);
  // The snapshot shown is this chat's live one, so its runs say whether this bot is working.
  const live = Boolean(
    chat && snapshot && threadId && snapshot.threadId === threadId && !isFirstFrame(snapshot),
  );
  const running = live && chatTurnRunning(snapshot);
  const target = userId && chat && threadId ? { userId, spaceId, threadId, ...chat } : null;
  const [sendingId, setSendingId] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const latest = useRef({ composer, key, items, running, pageOpen, target, teaching });
  latest.current = { composer, key, items, running, pageOpen, target, teaching };
  // Once a turn ends the whole queue goes, even after its first send starts the next turn.
  const batch = useRef<string | null>(null);

  const deliver = useCallback(
    async (message: QueuedChatMessage, imageHandling?: "file") => {
      // Read right before the send, with nothing awaited in between: the chat, the person and
      // teaching are the ones on screen when it leaves.
      const { key, teaching, target, composer } = latest.current;
      if (!key || teaching || inFlight.current || composer.sending) return;
      const queued = store.read(key).find((item) => item.id === message.id);
      if (!queued || !sameChat(queued, target)) return;
      const held = store.files(queued);
      if (held.state !== "ready") return;
      inFlight.current = queued.id;
      setSendingId(queued.id);
      let outcome: "sent" | "failed" | "picture" = "failed";
      try {
        const { botId, groupId, threadId } = queued.target;
        const accepted = await composer.sendMessage(
          queued.text,
          queued.mentions,
          queued.id,
          imageHandling,
          {
            botId,
            groupId,
            threadId,
            attachments: held.files.map((file, index) => ({
              id: `${queued.id}:${index}`,
              threadKey: draftKey,
              file,
            })),
            armed: NOTHING_ARMED,
            onImageConfirmation: () => {
              outcome = "picture";
            },
          },
        );
        if (accepted) outcome = "sent";
      } catch {
        // A thrown send failed like a refused one.
      } finally {
        // The composer's error strip says why; the message keeps its place and the queue waits.
        store.settle(key, queued.id, outcome);
        inFlight.current = null;
        setSendingId(null);
      }
    },
    [draftKey, store],
  );

  useEffect(() => {
    if (!key || !live || teaching || sendingId || composer.sending) return;
    const head = items[0];
    if (!head) {
      // The batch is over: words written in the next turn wait for its end.
      batch.current = null;
      return;
    }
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
  }, [key, live, teaching, running, items, sendingId, composer.sending, deliver, store]);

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
      const attachments = composer.activePendingAttachments;
      for (const attachment of attachments) composer.removeAttachment(attachment);
      store.enqueue(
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
    (message: QueuedChatMessage) => {
      const { key } = latest.current;
      if (!key || inFlight.current === message.id) return;
      const taken = store.take(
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
    (message: QueuedChatMessage) => {
      const { key } = latest.current;
      if (key && inFlight.current !== message.id) store.remove(key, message.id);
    },
    [store],
  );

  /** "Send as file" answers the model's picture question for the message that raised it. */
  const sendAsFile = useCallback(
    (message: QueuedChatMessage) => deliver(message, "file"),
    [deliver],
  );

  return { items, store, sendingId, send, edit, remove, sendNow: deliver, sendAsFile };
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
          const sending = queue.sendingId === message.id;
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
                disabled={sending}
                onClick={() => queue.edit(message)}
                className="shrink-0 rounded-full text-muted-foreground"
              >
                <Pencil size={14} strokeWidth={1.75} />
              </Button>
              {message.picture ? (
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
                onClick={() => queue.remove(message)}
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
