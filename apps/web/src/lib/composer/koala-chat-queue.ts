import type { ComposerMention, ComposerMentionBinding } from "@rakazo/core";
import { validateComposerMentionBindings } from "@rakazo/core";
import { desktopBridge } from "../platform/desktop";

/** Where a queued message goes: fixed when it is written, never the chat on screen at send time. */
type QueuedChatTarget = {
  userId: string;
  spaceId: string | null;
  botId?: string;
  groupId?: string;
  threadId?: string;
};

/**
 * A message written while the bot was still answering, kept in this tab until it goes.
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
  target: QueuedChatTarget;
  /** Files live only in this tab's memory; their names say what a reload lost. */
  attachmentNames: string[];
  /** Its last send failed: the queue waits on it, in its place, until the person acts. */
  failed?: true;
  /** The model cannot see its pictures: its row offers to send them as files. */
  picture?: true;
};

type QueuedChatFiles = { state: "ready"; files: File[] } | { state: "lost" };
type QueueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const PREFIX = "koala.chatSendQueue.";
/** The person whose queues this tab keeps: someone else signing in here finds none. */
const OWNER = `${PREFIX}owner`;
const EMPTY: readonly QueuedChatMessage[] = [];

/** One queue per person, space and chat. */
export function chatQueueKey(userId: string, spaceId: string | null, chatKey: string) {
  return `${PREFIX}${userId}.${spaceId ?? "-"}.${chatKey}`;
}

function parse(raw: string | null): readonly QueuedChatMessage[] {
  if (!raw) return EMPTY;
  try {
    const items: unknown = JSON.parse(raw);
    if (!Array.isArray(items)) return EMPTY;
    return items.flatMap((item: Partial<QueuedChatMessage> | null) => {
      const target = item?.target;
      if (
        typeof item?.id !== "string" ||
        typeof item.text !== "string" ||
        typeof target?.userId !== "string"
      )
        return [];
      const draft = typeof item.draft === "string" ? item.draft : item.text;
      return [
        {
          id: item.id,
          text: item.text,
          mentions: Array.isArray(item.mentions) ? item.mentions : [],
          draft,
          bindings: validateComposerMentionBindings(draft, item.bindings ?? []),
          target,
          attachmentNames: Array.isArray(item.attachmentNames)
            ? item.attachmentNames.filter((name) => typeof name === "string")
            : [],
          ...(item.failed ? { failed: true as const } : {}),
          ...(item.picture ? { picture: true as const } : {}),
        },
      ];
    });
  } catch {
    return EMPTY;
  }
}

/**
 * The queues of the tab they were written in. Memory holds them; the tab's session storage keeps
 * a copy so a reload of the same tab finds them again. Other tabs never see or send them.
 */
export function createChatQueueStore(storage: QueueStorage | null) {
  const queues = new Map<string, readonly QueuedChatMessage[]>();
  const files = new Map<string, File[]>();
  const listeners = new Map<string, Set<() => void>>();
  /** Queues whose last change the tab could not save: a reload would lose them. */
  const unsaved = new Set<string>();

  function stored(key: string) {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  let owner = stored(OWNER);

  function read(key: string) {
    let items = queues.get(key);
    if (!items) {
      items = parse(stored(key));
      queues.set(key, items);
    }
    return items;
  }

  /** Copies a queue for a reload; false when the tab has no storage, or it is full or refused. */
  function save(key: string, next: readonly QueuedChatMessage[]) {
    if (!storage) return false;
    try {
      if (next.length) storage.setItem(key, JSON.stringify(next));
      else storage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  function write(key: string, next: readonly QueuedChatMessage[]) {
    queues.set(key, next.length ? next : EMPTY);
    // A queue the tab could not save still holds in its memory; only a reload loses it.
    if (save(key, next) || !next.length) unsaved.delete(key);
    else unsaved.add(key);
    for (const listener of listeners.get(key) ?? []) listener();
  }

  function without(key: string, id: string) {
    files.delete(id);
    write(
      key,
      read(key).filter((item) => item.id !== id),
    );
  }

  function filesOf(message: QueuedChatMessage): QueuedChatFiles {
    const kept = files.get(message.id) ?? [];
    return kept.length === message.attachmentNames.length
      ? { state: "ready", files: kept }
      : { state: "lost" };
  }

  /** Leaves no queued words or files for whoever uses this tab next. */
  function clear() {
    files.clear();
    owner = null;
    try {
      if (storage) {
        for (let index = storage.length - 1; index >= 0; index--) {
          const key = storage.key(index);
          if (key?.startsWith(PREFIX)) storage.removeItem(key);
        }
      }
    } catch {
      // Without storage nothing was saved.
    }
    for (const key of queues.keys()) write(key, EMPTY);
  }

  return {
    read,
    subscribe(key: string, listener: () => void) {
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
    },
    files: filesOf,

    /** Files held in memory, or words the tab could not save: a reload would lose them. */
    holdsUnsavedWork() {
      return files.size > 0 || unsaved.size > 0;
    },

    enqueue(
      key: string,
      message: Pick<
        QueuedChatMessage,
        "id" | "text" | "mentions" | "draft" | "bindings" | "target"
      >,
      attached: readonly File[] = [],
    ) {
      if (attached.length) files.set(message.id, [...attached]);
      write(key, [
        ...read(key).filter((item) => item.id !== message.id),
        { ...message, attachmentNames: attached.map((file) => file.name) },
      ]);
    },

    /** A sent message leaves; a failed one stays in its place and holds the queue. */
    settle(key: string, id: string, outcome: "sent" | "failed" | "picture") {
      if (outcome === "sent") return without(key, id);
      write(
        key,
        read(key).map((item) =>
          item.id === id
            ? { ...item, failed: true, ...(outcome === "picture" ? { picture: true } : {}) }
            : item,
        ),
      );
    },

    /**
     * Takes a message out for Edit. `accept` gets its files first and can refuse, so a message
     * whose files the composer cannot take stays queued with them.
     */
    take(
      key: string,
      id: string,
      accept: (message: QueuedChatMessage, files: File[]) => boolean = () => true,
    ) {
      const message = read(key).find((item) => item.id === id);
      if (!message) return null;
      const held = filesOf(message);
      const kept = held.state === "ready" ? held.files : [];
      if (!accept(message, kept)) return null;
      without(key, id);
      return { message, files: kept };
    },

    remove: without,

    /** The person signed in to this tab; another one before them leaves nothing queued. */
    signedIn(userId: string) {
      if (owner !== null && owner !== userId) clear();
      owner = userId;
      try {
        storage?.setItem(OWNER, userId);
      } catch {
        // The owner then lives in memory only, as the queues do.
      }
    },

    clear,
  };
}

export type ChatQueueStore = ReturnType<typeof createChatQueueStore>;

function browserStorage(): QueueStorage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

let browserStore: ChatQueueStore | null = null;

/** This tab's queues. */
export function chatQueueStore() {
  if (!browserStore) {
    browserStore = createChatQueueStore(browserStorage());
    // Electron would keep the window open without asking, so only a browser asks.
    if (typeof window !== "undefined" && !desktopBridge())
      window.addEventListener("beforeunload", askBeforeLosingWork);
  }
  return browserStore;
}

/** Leaving would lose queued files or words the tab could not save: the browser asks first. */
function askBeforeLosingWork(event: BeforeUnloadEvent) {
  if (!browserStore?.holdsUnsavedWork()) return;
  event.preventDefault();
  // Older browsers ask only when a value is set; each browser shows its own words, in its language.
  event.returnValue = true;
}

/** Signing out leaves no queued words or files for whoever uses this tab next. */
export function clearChatQueues() {
  chatQueueStore().clear();
}

/** The page learned who is signed in: another person, or nobody, finds no queued words here. */
export function syncChatQueueOwner(userId: string | null) {
  if (userId) chatQueueStore().signedIn(userId);
  else clearChatQueues();
}

/** An update reload waits while it would lose queued files or words the tab could not save. */
export function chatQueuesHoldUnsavedWork() {
  return chatQueueStore().holdsUnsavedWork();
}

const firstFrames = new WeakSet<object>();

/**
 * Marks the snapshot a chat paints from memory (its cache or the space's saved start) as it
 * opens, before its live load: the queue sends nothing on it. Every later commit is a new object.
 */
export function koalaFirstFrame<T extends object>(snapshot: T): T {
  firstFrames.add(snapshot);
  return snapshot;
}

export function isFirstFrame(snapshot: object) {
  return firstFrames.has(snapshot);
}

const uploadIds = new WeakMap<File, string>();

/**
 * The id a queued file uploads under, kept from its first send. A send the server refused may have
 * saved the file already: sent again, from its row or from the composer after Edit, the same id
 * gets back the saved copy, and the server keeps no second one.
 */
export function queuedUploadId(file: File, id: string): string {
  const kept = uploadIds.get(file) ?? id;
  uploadIds.set(file, kept);
  return kept;
}

/** A pending attachment uploads under the id its queued send gave its file, if it had one. */
export function koalaUploadId(attachment: { id: string; file: File }): string {
  return uploadIds.get(attachment.file) ?? attachment.id;
}
