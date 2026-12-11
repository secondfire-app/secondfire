import { deferred } from "@rakazo/core/test-async";
import type { ChatQueueStore } from "./koala-chat-queue";
import { createChatQueueStore } from "./koala-chat-queue";

/**
 * Browser tabs that share one `localStorage` and one Web Locks manager, as tabs of one browser
 * do. A write in one tab reaches the others as a `storage` event in a later task, and
 * closing a tab releases its locks.
 */
export function browserTabs() {
  const data = new Map<string, string>();
  const tails = new Map<string, Promise<void>>();
  const tabs: ChatQueueStore[] = [];
  const announce = (writer: ChatQueueStore, key: string | null) =>
    setTimeout(() => {
      for (const tab of tabs) if (tab !== writer) tab.changed(key);
    }, 0);

  function open() {
    const releases: Array<() => void> = [];
    let tab!: ChatQueueStore;
    const storage = {
      get length() {
        return data.size;
      },
      key: (index: number) => [...data.keys()][index] ?? null,
      getItem: (key: string) => data.get(key) ?? null,
      setItem(key: string, value: string) {
        data.set(key, value);
        announce(tab, key);
      },
      removeItem(key: string) {
        data.delete(key);
        announce(tab, key);
      },
    };
    const locks = {
      request(name: string, callback: () => unknown) {
        const before = tails.get(name) ?? Promise.resolve();
        const held = deferred<void>();
        const release = () => held.resolve();
        releases.push(release);
        tails.set(
          name,
          before.then(() => held.promise),
        );
        return before.then(async () => {
          try {
            return await callback();
          } finally {
            release();
          }
        });
      },
    };
    tab = createChatQueueStore({ storage, locks });
    tabs.push(tab);
    return Object.assign(tab, {
      /** The tab closes: its locks go, and the other tabs see it gone. */
      close() {
        tabs.splice(tabs.indexOf(tab), 1);
        for (const release of releases) release();
      },
    });
  }

  return { open, data };
}
