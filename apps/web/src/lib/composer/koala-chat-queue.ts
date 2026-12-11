import type { ComposerMention, ComposerMentionBinding } from "@rakazo/core";
import { newClientId, validateComposerMentionBindings } from "@rakazo/core";

/** Where a queued message goes: fixed when it is written, never the chat on screen at send time. */
type QueuedChatTarget = {
  userId: string;
  spaceId: string | null;
  botId?: string;
  groupId?: string;
  threadId?: string;
};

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
  target: QueuedChatTarget;
  /** Files live only in the memory of the tab that queued them; their names say what is missing. */
  attachmentNames: string[];
  filesTab?: string;
  /** The tab sending it now: no other tab sends, edits or deletes it while that tab is open. */
  claim?: { tab: string; at: number };
  /** Its last send failed: the queue waits on it, in its place, until the person acts. */
  failed?: true;
};

type QueuedChatFiles =
  | { state: "ready"; files: File[] }
  /** Another open tab holds them and sends the message. */
  | { state: "elsewhere" }
  /** The tab that held them is gone: the message asks for them again. */
  | { state: "lost" };

type QueueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
type QueueLocks = {
  request: (name: string, callback: () => unknown) => Promise<unknown>;
};

const PREFIX = "koala.chatSendQueue.";
const LOCK_PREFIX = "koala.chatSendQueue:";
/** Without Web Locks a tab cannot see whether another is still open: its claim lapses instead. */
const CLAIM_LAPSE_MS = 120_000;
const EMPTY: readonly QueuedChatMessage[] = [];

/** One queue per person and chat: another account on this browser never sees it. */
export function chatQueueKey(userId: string, chatKey: string) {
  return `${PREFIX}${userId}.${chatKey}`;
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
          ...(typeof item.filesTab === "string" ? { filesTab: item.filesTab } : {}),
          ...(typeof item.claim?.tab === "string" && typeof item.claim.at === "number"
            ? { claim: { tab: item.claim.tab, at: item.claim.at } }
            : {}),
          ...(item.failed ? { failed: true as const } : {}),
        },
      ];
    });
  } catch {
    return EMPTY;
  }
}

/**
 * The queues of every chat, shared by the tabs of this browser. Each change re-reads the stored
 * queue under a Web Lock and writes it back before the lock is released, and a `storage` event
 * tells the other tabs, so no tab writes over another's change. A message goes only after its
 * tab claims it; each tab holds a lock for as long as it is open, so the others know when a
 * claim, or the files only that tab holds, are gone with it.
 */
export function createChatQueueStore({
  storage,
  locks,
  tab = newClientId(),
  now = Date.now,
}: {
  storage: QueueStorage | null;
  locks: QueueLocks | null;
  tab?: string;
  now?: () => number;
}) {
  const cache = new Map<string, { raw: string | null; items: readonly QueuedChatMessage[] }>();
  const files = new Map<string, { key: string; files: File[] }>();
  const listeners = new Map<string, Set<() => void>>();
  const watched = new Set<string>();
  const closed = new Set<string>();
  const chains = new Map<string, Promise<unknown>>();

  // Held until the tab closes; another tab waiting on it learns the moment this one is gone.
  void locks?.request(`${LOCK_PREFIX}tab:${tab}`, () => new Promise(() => {}));

  function notify(key: string) {
    for (const listener of listeners.get(key) ?? []) listener();
  }

  function stored(key: string) {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  /** The queue as stored now; the cached copy when this browser keeps nothing. */
  function load(key: string) {
    if (!storage) return cache.get(key)?.items ?? EMPTY;
    const raw = stored(key);
    const cached = cache.get(key);
    if (cached && cached.raw === raw) return cached.items;
    const items = parse(raw);
    cache.set(key, { raw, items });
    // Files of messages another tab took out are no longer this tab's to keep.
    for (const [id, held] of files)
      if (held.key === key && !items.some((item) => item.id === id)) files.delete(id);
    if (cached) notify(key);
    return items;
  }

  function write(key: string, next: readonly QueuedChatMessage[]) {
    const raw = next.length ? JSON.stringify(next) : null;
    cache.set(key, { raw, items: next.length ? next : EMPTY });
    try {
      if (raw) storage?.setItem(key, raw);
      else storage?.removeItem(key);
    } catch {
      // Quota or private mode: the queue still holds in this tab until reload.
    }
    notify(key);
  }

  function isOpen(other: string) {
    if (other === tab) return true;
    if (!locks) return false;
    if (!watched.has(other)) {
      watched.add(other);
      void locks.request(`${LOCK_PREFIX}tab:${other}`, () => {
        closed.add(other);
        // A new array, so screens reading the queue see its claims and files change.
        for (const [key, entry] of cache)
          if (entry.items.some((item) => item.claim?.tab === other || item.filesTab === other)) {
            cache.set(key, { ...entry, items: [...entry.items] });
            notify(key);
          }
      });
    }
    return !closed.has(other);
  }

  /** Another tab, or this one, is sending the message right now. */
  function claimed(message: QueuedChatMessage) {
    const claim = message.claim;
    if (!claim) return false;
    if (claim.tab === tab) return true;
    return locks ? isOpen(claim.tab) : now() - claim.at < CLAIM_LAPSE_MS;
  }

  function filesOf(message: QueuedChatMessage): QueuedChatFiles {
    if (!message.attachmentNames.length) return { state: "ready", files: [] };
    if (message.filesTab === tab) {
      const kept = files.get(message.id)?.files ?? [];
      return kept.length === message.attachmentNames.length
        ? { state: "ready", files: kept }
        : { state: "lost" };
    }
    return message.filesTab && isOpen(message.filesTab)
      ? { state: "elsewhere" }
      : { state: "lost" };
  }

  /** Runs `change` on the stored queue with no other tab in between. */
  function locked<T>(key: string, change: (current: readonly QueuedChatMessage[]) => T) {
    const run = () => change(load(key));
    if (locks) return locks.request(`${LOCK_PREFIX}${key}`, run) as Promise<T>;
    const result = (chains.get(key) ?? Promise.resolve()).then(run);
    // The caller gets the failure; the next change still runs after it.
    chains.set(key, Promise.allSettled([result]));
    return result;
  }

  return {
    tab,
    read: (key: string) => (cache.has(key) ? cache.get(key)!.items : load(key)),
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
    claimed,
    files: filesOf,

    enqueue(
      key: string,
      message: Pick<
        QueuedChatMessage,
        "id" | "text" | "mentions" | "draft" | "bindings" | "target"
      >,
      attached: readonly File[] = [],
    ) {
      return locked(key, (current) => {
        if (attached.length) files.set(message.id, { key, files: [...attached] });
        write(key, [
          ...current.filter((item) => item.id !== message.id),
          {
            ...message,
            attachmentNames: attached.map((file) => file.name),
            ...(attached.length ? { filesTab: tab } : {}),
          },
        ]);
      });
    },

    /** Marks the message as this tab's to send; null when it is gone or another tab has it. */
    claim(key: string, id: string) {
      return locked(key, (current) => {
        const message = current.find((item) => item.id === id);
        if (!message || claimed(message)) return null;
        const held = filesOf(message);
        if (held.state !== "ready") return null;
        const claim = { tab, at: now() };
        write(
          key,
          current.map((item) => (item === message ? { ...item, claim } : item)),
        );
        return { message: { ...message, claim }, files: held.files };
      });
    },

    /** Ends this tab's claim: a sent message leaves, a failed one stays in its place. */
    settle(key: string, id: string, outcome: "sent" | "failed" | "released") {
      return locked(key, (current) => {
        if (outcome === "sent") files.delete(id);
        const message = current.find((item) => item.id === id);
        if (!message) return;
        if (outcome === "sent") {
          write(
            key,
            current.filter((item) => item !== message),
          );
          return;
        }
        const { claim: _claim, ...rest } = message;
        write(
          key,
          current.map((item) =>
            item === message
              ? { ...rest, ...(outcome === "failed" ? { failed: true as const } : {}) }
              : item,
          ),
        );
      });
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
      return locked(key, (current) => {
        const message = current.find((item) => item.id === id);
        if (!message || claimed(message)) return null;
        const held = filesOf(message);
        if (held.state === "elsewhere") return null;
        const kept = held.state === "ready" ? held.files : [];
        if (!accept(message, kept)) return null;
        files.delete(id);
        write(
          key,
          current.filter((item) => item !== message),
        );
        return { message, files: kept };
      });
    },

    remove(key: string, id: string) {
      return locked(key, (current) => {
        const message = current.find((item) => item.id === id);
        if (!message || claimed(message)) return false;
        files.delete(id);
        write(
          key,
          current.filter((item) => item !== message),
        );
        return true;
      });
    },

    /** Another tab changed the stored queues (`null`: it cleared them all). */
    changed(key: string | null) {
      if (key !== null && !key.startsWith(PREFIX)) return;
      const keys = key === null ? [...cache.keys()] : [key];
      for (const changed of keys) if (cache.has(changed)) load(changed);
    },

    /** Signing out leaves no queued words or files for whoever uses this browser next. */
    clear() {
      files.clear();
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
      const keys = [...cache.keys()];
      cache.clear();
      for (const key of keys) notify(key);
    },
  };
}

export type ChatQueueStore = ReturnType<typeof createChatQueueStore>;

function browserStorage(): QueueStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function browserLocks(): QueueLocks | null {
  return typeof navigator !== "undefined" && navigator.locks ? navigator.locks : null;
}

let browserStore: ChatQueueStore | null = null;

/** This tab's view of the browser's queues. */
export function chatQueueStore() {
  if (!browserStore) {
    const store = createChatQueueStore({ storage: browserStorage(), locks: browserLocks() });
    if (typeof window !== "undefined")
      window.addEventListener("storage", (event) => store.changed(event.key));
    browserStore = store;
  }
  return browserStore;
}

/** Signing out leaves no queued words or files for whoever uses this browser next. */
export function clearChatQueues() {
  chatQueueStore().clear();
}
