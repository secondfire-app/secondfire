import type { ComposerMention, ComposerMentionBinding } from "@rakazo/core";
import { validateComposerMentionBindings } from "@rakazo/core";

/**
 * A message written while the bot was still answering, kept on this device until it goes.
 * `id` is also the client nonce of its send, so a retry after an unanswered send cannot
 * create a second message.
 */
export type QueuedChatMessage = {
  id: string;
  /** What the send carries. */
  text: string;
  mentions: ComposerMention[];
  /** The composer's words and mention chips, put back by Edit. */
  draft: string;
  bindings: ComposerMentionBinding[];
  /** Files live only in memory; their names say what a reload left behind. */
  attachmentNames: string[];
  /** Its last send failed: the queue waits on it until the person acts. */
  failed?: true;
};

const KOALA_CHAT_QUEUE_PREFIX = "koala.chatSendQueue.";

type QueueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const EMPTY: readonly QueuedChatMessage[] = [];
const queues = new Map<string, readonly QueuedChatMessage[]>();
const files = new Map<string, File[]>();
const listeners = new Map<string, Set<() => void>>();

function localStore(): QueueStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** One queue per person and chat: another account on this browser never sees it. */
export function chatQueueKey(userId: string, chatKey: string) {
  return `${KOALA_CHAT_QUEUE_PREFIX}${userId}.${chatKey}`;
}

function parse(raw: string | null): readonly QueuedChatMessage[] {
  if (!raw) return EMPTY;
  try {
    const items: unknown = JSON.parse(raw);
    if (!Array.isArray(items)) return EMPTY;
    return items.flatMap((item: Partial<QueuedChatMessage> | null) => {
      if (typeof item?.id !== "string" || typeof item.text !== "string") return [];
      const draft = typeof item.draft === "string" ? item.draft : item.text;
      return [
        {
          id: item.id,
          text: item.text,
          mentions: Array.isArray(item.mentions) ? item.mentions : [],
          draft,
          bindings: validateComposerMentionBindings(draft, item.bindings ?? []),
          attachmentNames: Array.isArray(item.attachmentNames)
            ? item.attachmentNames.filter((name) => typeof name === "string")
            : [],
          ...(item.failed ? { failed: true as const } : {}),
        },
      ];
    });
  } catch {
    return EMPTY;
  }
}

/** The queue in order, the same array until it changes (a `useSyncExternalStore` snapshot). */
export function readChatQueue(key: string, storage = localStore()): readonly QueuedChatMessage[] {
  const cached = queues.get(key);
  if (cached) return cached;
  let stored: readonly QueuedChatMessage[] = EMPTY;
  try {
    stored = parse(storage?.getItem(key) ?? null);
  } catch {
    // Without storage the queue lives only in memory.
  }
  queues.set(key, stored);
  return stored;
}

function writeChatQueue(
  key: string,
  next: readonly QueuedChatMessage[],
  storage: QueueStorage | null,
) {
  queues.set(key, next.length ? next : EMPTY);
  try {
    if (next.length) storage?.setItem(key, JSON.stringify(next));
    else storage?.removeItem(key);
  } catch {
    // Quota or private mode: the queue still holds in memory until reload.
  }
  for (const listener of listeners.get(key) ?? []) listener();
}

export function subscribeChatQueue(key: string, listener: () => void) {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(key);
  };
}

export function enqueueChatMessage(
  key: string,
  message: Omit<QueuedChatMessage, "attachmentNames">,
  attached: readonly File[] = [],
  storage = localStore(),
) {
  if (attached.length) files.set(message.id, [...attached]);
  const current = readChatQueue(key, storage).filter((item) => item.id !== message.id);
  writeChatQueue(
    key,
    [...current, { ...message, attachmentNames: attached.map((file) => file.name) }],
    storage,
  );
}

/** The files a message carries, or null when a reload lost them and it cannot go as written. */
export function queuedChatFiles(message: QueuedChatMessage): File[] | null {
  const kept = files.get(message.id) ?? [];
  return kept.length === message.attachmentNames.length ? kept : null;
}

/** Takes a message out of its queue with its files, for Edit, Delete or a send that went. */
export function removeQueuedChatMessage(key: string, id: string, storage = localStore()) {
  const current = readChatQueue(key, storage);
  const message = current.find((item) => item.id === id);
  if (!message) return null;
  const kept = files.get(id) ?? [];
  files.delete(id);
  writeChatQueue(
    key,
    current.filter((item) => item !== message),
    storage,
  );
  return { message, files: kept };
}

/** A failed send goes back to the head of its queue, which waits on it. */
export function markQueuedChatMessageFailed(key: string, id: string, storage = localStore()) {
  const current = readChatQueue(key, storage);
  const message = current.find((item) => item.id === id);
  if (!message) return;
  writeChatQueue(
    key,
    [{ ...message, failed: true }, ...current.filter((item) => item !== message)],
    storage,
  );
}

/** Signing out leaves no queued words or files for whoever uses this browser next. */
export function clearChatQueues(storage: Storage | null = localStore() as Storage | null) {
  files.clear();
  const keys = [...queues.keys()];
  queues.clear();
  try {
    if (storage) {
      for (let index = storage.length - 1; index >= 0; index--) {
        const key = storage.key(index);
        if (key?.startsWith(KOALA_CHAT_QUEUE_PREFIX)) storage.removeItem(key);
      }
    }
  } catch {
    // Without storage nothing was saved.
  }
  for (const key of keys) for (const listener of listeners.get(key) ?? []) listener();
}
