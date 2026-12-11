import { useLingui } from "@lingui/react/macro";
import type { ThreadSnapshot } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import { activeThreadRuns, isRunWorking, serializeComposerPrompt } from "@rakazo/core";
import { Button } from "@rakazo/ui-web";
import { ArrowUp, CircleAlert, Paperclip, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  readComposerDraft,
  readComposerDraftBindings,
  replaceComposerDraft,
} from "../../../lib/composer/composer-draft";
import type { QueuedChatMessage } from "../../../lib/composer/koala-chat-queue";
import {
  chatQueueKey,
  enqueueChatMessage,
  markQueuedChatMessageFailed,
  queuedChatFiles,
  readChatQueue,
  removeQueuedChatMessage,
  subscribeChatQueue,
} from "../../../lib/composer/koala-chat-queue";
import { usePageSession } from "../../../lib/pages/pages";
import type { PendingAttachment } from "../chat/chat-shared";

/** What the queue needs from `useComposerActions`. */
export type KoalaQueueComposer = {
  sendMessage: (
    text: string,
    mentions: ComposerMention[],
    clientNonce: string,
    imageHandling?: "file",
    koalaAttachments?: PendingAttachment[],
  ) => Promise<boolean>;
  sending: boolean;
  activePendingAttachments: PendingAttachment[];
  removeAttachment: (attachment: PendingAttachment) => void;
  onAttachmentPick: (files: readonly File[]) => boolean;
  replyTarget: unknown;
};

const NONE: readonly QueuedChatMessage[] = [];
const noDockState = { page: null };
const noDock = { subscribe: () => () => {}, get: () => noDockState };

/** The chat's bot is working on a turn; a card waiting on the person is not, its answer goes now. */
function chatTurnRunning(snapshot: ThreadSnapshot | null) {
  return activeThreadRuns(snapshot).some((run) => isRunWorking(run.status));
}

/**
 * Messages written while the bot answers wait here, on this device, and go when its turn ends:
 * all together, as the original folds every message that lands during a run into that run. Send
 * now delivers one at once, into the running turn. Only the chat on screen sends its queue.
 */
export function useKoalaChatQueue({
  composer,
  userId,
  draftKey,
  threadId,
  snapshot,
}: {
  composer: KoalaQueueComposer;
  userId: string | undefined;
  /** The composer's draft key: one bot thread or one group. */
  draftKey: string;
  threadId: string | undefined;
  snapshot: ThreadSnapshot | null;
}) {
  const key = userId ? chatQueueKey(userId, draftKey) : null;
  const subscribe = useCallback(
    (listener: () => void) => (key ? subscribeChatQueue(key, listener) : () => {}),
    [key],
  );
  const items = useSyncExternalStore(subscribe, () => (key ? readChatQueue(key) : NONE));
  const dock = usePageSession()?.dock ?? noDock;
  const pageOpen = useSyncExternalStore(dock.subscribe, () => dock.get().page !== null);
  // The snapshot shown belongs to this chat, so its runs say whether this bot is working.
  const ready = Boolean(snapshot && threadId && snapshot.threadId === threadId);
  const running = ready && chatTurnRunning(snapshot);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const latest = useRef({ composer, key, items, running, pageOpen, sendingId });
  latest.current = { composer, key, items, running, pageOpen, sendingId };
  // Once a turn ends the whole queue goes, even after its first send starts the next turn.
  const batch = useRef<string | null>(null);

  const deliver = useCallback(
    async (message: QueuedChatMessage) => {
      const { composer, key, sendingId } = latest.current;
      const files = queuedChatFiles(message);
      if (!key || sendingId || composer.sending || !files) return;
      setSendingId(message.id);
      latest.current.sendingId = message.id;
      const attachments = files.map((file, index) => ({
        id: `${message.id}:${index}`,
        threadKey: draftKey,
        file,
      }));
      let accepted = false;
      try {
        accepted = await composer.sendMessage(
          message.text,
          message.mentions,
          message.id,
          undefined,
          attachments,
        );
      } catch {
        accepted = false;
      } finally {
        setSendingId(null);
      }
      // The composer's error strip says why; the message waits at the head for another try.
      if (accepted) removeQueuedChatMessage(key, message.id);
      else markQueuedChatMessageFailed(key, message.id);
    },
    [draftKey],
  );

  useEffect(() => {
    if (!key || !ready || sendingId || composer.sending) return;
    const head = items[0];
    if (!head || head.failed || !queuedChatFiles(head)) {
      batch.current = null;
      return;
    }
    if (running && batch.current !== key) return;
    batch.current = key;
    void deliver(head);
  }, [key, ready, running, items, sendingId, composer.sending, deliver]);

  /** The composer's send: while the bot works, or behind earlier queued words, it queues. */
  const send = useCallback(
    async (
      text: string,
      mentions: ComposerMention[],
      clientNonce: string,
      imageHandling?: "file",
    ) => {
      const { composer, key, items, running, pageOpen } = latest.current;
      const draft = readComposerDraft(draftKey);
      // A skill, a reply, an open page or a file resend shape the send at the moment it goes.
      const plain =
        !imageHandling &&
        !pageOpen &&
        !composer.replyTarget &&
        serializeComposerPrompt(draft, null) === text;
      if (!key || !plain || (!running && !items.length))
        return imageHandling
          ? composer.sendMessage(text, mentions, clientNonce, imageHandling)
          : composer.sendMessage(text, mentions, clientNonce);
      const attachments = composer.activePendingAttachments;
      enqueueChatMessage(
        key,
        { id: clientNonce, text, mentions, draft, bindings: readComposerDraftBindings(draftKey) },
        attachments.map((attachment) => attachment.file),
      );
      for (const attachment of attachments) composer.removeAttachment(attachment);
      return true;
    },
    [draftKey],
  );

  /** Edit puts the words, chips and files back in the composer, ahead of any draft there. */
  const edit = useCallback(
    (message: QueuedChatMessage) => {
      const { composer, key } = latest.current;
      if (!key) return;
      const taken = removeQueuedChatMessage(key, message.id);
      if (!taken) return;
      const current = readComposerDraft(draftKey);
      const offset = message.draft.length + 1;
      replaceComposerDraft(draftKey, current ? `${message.draft}\n${current}` : message.draft, [
        ...message.bindings,
        ...readComposerDraftBindings(draftKey).map((binding) => ({
          ...binding,
          start: binding.start + offset,
          end: binding.end + offset,
        })),
      ]);
      if (taken.files.length) composer.onAttachmentPick(taken.files);
      document.querySelector<HTMLTextAreaElement>('textarea[name="chat-message"]')?.focus();
    },
    [draftKey],
  );

  const remove = useCallback((message: QueuedChatMessage) => {
    const { key } = latest.current;
    if (key) removeQueuedChatMessage(key, message.id);
  }, []);

  return { items, sendingId, send, edit, remove, sendNow: deliver };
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
          const lost = queuedChatFiles(message) === null;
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
              ) : lost ? (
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
              <Button
                variant="ghost"
                size="sm"
                aria-label={t`Send now`}
                title={t`Send now`}
                disabled={disabled || queue.sendingId !== null || lost}
                onClick={() => void queue.sendNow(message)}
                className="shrink-0 rounded-full text-muted-foreground"
              >
                <ArrowUp size={14} strokeWidth={2} />
                {/* A phone keeps the arrow alone, so the words keep their room. */}
                <span className="hidden sm:inline">{t`Send now`}</span>
              </Button>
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
