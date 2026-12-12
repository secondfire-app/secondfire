// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import { clearComposerDrafts } from "./composer-draft";
import { chatQueueKey, chatQueueStore, createChatQueueStore } from "./koala-chat-queue";

const KEY = chatQueueKey("user-1", "space-1", "bot:a:t1");
const message = (id: string, text = id, userId = "user-1") => ({
  id,
  text,
  mentions: [],
  draft: text,
  bindings: [],
  target: { userId, spaceId: "space-1", botId: "a", threadId: "t1" },
});
const ids = (store: { read: (key: string) => readonly { id: string }[] }, key = KEY) =>
  store.read(key).map((item) => item.id);

afterEach(() => {
  clearComposerDrafts();
  sessionStorage.clear();
  vi.resetModules();
});

it("keeps messages in order, a failed send in its place, and a picture question on its message", () => {
  const store = createChatQueueStore(sessionStorage);
  for (const id of ["one", "two", "three"]) store.enqueue(KEY, message(id));
  store.settle(KEY, "two", "failed");
  store.settle(KEY, "three", "picture");
  store.settle(KEY, "one", "sent");
  expect(store.read(KEY).map(({ id, failed, picture }) => [id, failed, picture])).toEqual([
    ["two", true, undefined],
    ["three", true, true],
  ]);
});

it("finds this tab's queue after a reload, with the files it lost named", () => {
  const photo = new File(["x"], "photo.png", { type: "image/png" });
  const before = createChatQueueStore(sessionStorage);
  before.enqueue(KEY, message("photo"), [photo]);
  before.enqueue(KEY, message("words"));
  expect(before.files(before.read(KEY)[0]!)).toEqual({ state: "ready", files: [photo] });

  const reloaded = createChatQueueStore(sessionStorage);
  const [withFile, words] = reloaded.read(KEY);
  expect(withFile?.attachmentNames).toEqual(["photo.png"]);
  expect(reloaded.files(withFile!)).toEqual({ state: "lost" });
  expect(reloaded.files(words!)).toEqual({ state: "ready", files: [] });
});

/** A tab storage that is full. */
const full = {
  length: 0,
  key: () => null,
  getItem: () => null,
  setItem() {
    throw new DOMException("full", "QuotaExceededError");
  },
  removeItem() {},
};

it("keeps and shows a queued message when the tab cannot save it", () => {
  const store = createChatQueueStore(full);
  const changed = vi.fn();
  store.subscribe(KEY, changed);
  store.enqueue(KEY, message("one"));
  store.enqueue(KEY, message("two"));
  store.settle(KEY, "one", "failed");
  expect(changed).toHaveBeenCalledTimes(3);
  expect(store.read(KEY).map((item) => [item.id, item.failed ?? false])).toEqual([
    ["one", true],
    ["two", false],
  ]);
});

it("keeps each chat, space and person apart", () => {
  const store = createChatQueueStore(sessionStorage);
  store.enqueue(KEY, message("mine"));
  expect(ids(store, chatQueueKey("user-1", "space-1", "bot:a:t2"))).toEqual([]);
  expect(ids(store, chatQueueKey("user-1", "space-1", "group:g"))).toEqual([]);
  expect(ids(store, chatQueueKey("user-1", "space-2", "bot:a:t1"))).toEqual([]);
  expect(ids(store, chatQueueKey("user-2", "space-1", "bot:a:t1"))).toEqual([]);
});

it("leaves nothing queued for another person who signs in to the tab", () => {
  const store = createChatQueueStore(sessionStorage);
  store.signedIn("user-1");
  store.enqueue(KEY, message("mine"), [new File(["x"], "a.pdf")]);
  store.signedIn("user-1");
  expect(ids(store)).toEqual(["mine"]);

  // The tab reloads after another tab switched the account.
  const reloaded = createChatQueueStore(sessionStorage);
  reloaded.signedIn("user-2");
  expect(ids(reloaded)).toEqual([]);
  expect(Object.keys(sessionStorage)).toEqual(["koala.chatSendQueue.owner"]);
});

it("leaves nothing of a Reserved chat's queue in the tab after sign-out", async () => {
  const key = chatQueueKey("user-1", "space-1", "bot:reserved:t9");
  const store = chatQueueStore();
  store.enqueue(key, message("riservato", "Contratto cliente"), [new File(["x"], "a.pdf")]);
  expect(sessionStorage.getItem(key)).toContain("Contratto cliente");
  expect(Object.values(localStorage).join()).not.toContain("Contratto cliente");
  const queued = store.read(key)[0]!;

  clearComposerDrafts();

  expect(sessionStorage.getItem(key)).toBeNull();
  expect(store.read(key)).toEqual([]);
  expect(store.files(queued)).toEqual({ state: "lost" });
  vi.resetModules();
  const reloaded = await import("./koala-chat-queue");
  expect(reloaded.chatQueueStore().read(key)).toEqual([]);
});

it("skips a damaged record instead of failing the chat", () => {
  sessionStorage.setItem(KEY, '[{"id":1},null,{"id":"ok","text":"hi","target":{"userId":"u"}}]');
  expect(ids(createChatQueueStore(sessionStorage))).toEqual(["ok"]);
});

it("tells a reload what it would lose: files in memory and words the tab could not save", () => {
  const store = createChatQueueStore(sessionStorage);
  store.enqueue(KEY, message("words"));
  expect(store.holdsUnsavedWork()).toBe(false);
  store.enqueue(KEY, message("photo"), [new File(["x"], "photo.png")]);
  expect(store.holdsUnsavedWork()).toBe(true);
  store.settle(KEY, "photo", "sent");
  expect(store.holdsUnsavedWork()).toBe(false);

  const unsaved = createChatQueueStore(full);
  unsaved.enqueue(KEY, message("words"));
  expect(unsaved.holdsUnsavedWork()).toBe(true);
  unsaved.remove(KEY, "words");
  expect(unsaved.holdsUnsavedWork()).toBe(false);
});

it("counts every queued message as unsaved when the tab has no session storage", () => {
  const store = createChatQueueStore(null);
  store.enqueue(KEY, message("words"));
  expect(store.holdsUnsavedWork()).toBe(true);
  store.remove(KEY, "words");
  expect(store.holdsUnsavedWork()).toBe(false);
});

/** Whether the browser asks before the page leaves. */
function asksBeforeLeaving() {
  const leaving = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
}

it("has the browser ask before the tab leaves while queued words have nowhere to be saved", async () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")!;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get() {
      throw new DOMException("denied", "SecurityError");
    },
  });
  try {
    const queues = await import("./koala-chat-queue");
    queues.chatQueueStore().enqueue(KEY, message("words"));
    expect(queues.chatQueuesHoldUnsavedWork()).toBe(true);
    expect(asksBeforeLeaving()).toBe(true);
    queues.clearChatQueues();
    expect(asksBeforeLeaving()).toBe(false);
  } finally {
    Object.defineProperty(globalThis, "sessionStorage", storage);
  }
});

it("never holds the desktop app's window, which would stay open without asking", async () => {
  const desktop = window as { rakazoDesktop?: unknown };
  desktop.rakazoDesktop = {};
  try {
    const queues = await import("./koala-chat-queue");
    queues.chatQueueStore().enqueue(KEY, message("photo"), [new File(["x"], "photo.png")]);
    expect(queues.chatQueuesHoldUnsavedWork()).toBe(true);
    expect(asksBeforeLeaving()).toBe(false);
    queues.clearChatQueues();
  } finally {
    delete desktop.rakazoDesktop;
  }
});
