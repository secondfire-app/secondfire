// @vitest-environment jsdom

import { flush } from "@rakazo/core/test-async";
import { afterEach, expect, it, vi } from "vitest";
import { clearComposerDrafts } from "./composer-draft";
import { chatQueueKey, chatQueueStore, createChatQueueStore } from "./koala-chat-queue";
import { browserTabs } from "./koala-chat-queue.test-support";

const KEY = chatQueueKey("user-1", "bot:a:t1");
const message = (id: string, text = id) => ({
  id,
  text,
  mentions: [],
  draft: text,
  bindings: [],
  target: { userId: "user-1", spaceId: null, botId: "a", threadId: "t1" },
});
const ids = (tab: { read: (key: string) => readonly { id: string }[] }, key = KEY) =>
  tab.read(key).map((item) => item.id);

async function settle() {
  for (let index = 0; index < 20; index++) await flush();
}

afterEach(() => {
  clearComposerDrafts();
  vi.resetModules();
});

it("keeps messages in order, and a failed send in its place", async () => {
  const tab = browserTabs().open();
  for (const id of ["one", "two", "three"]) await tab.enqueue(KEY, message(id));
  await tab.claim(KEY, "two");
  await tab.settle(KEY, "two", "failed");
  expect(tab.read(KEY).map((item) => [item.id, item.failed ?? false])).toEqual([
    ["one", false],
    ["two", true],
    ["three", false],
  ]);
});

it("never loses or brings back another tab's change", async () => {
  const tabs = browserTabs();
  const first = tabs.open();
  const second = tabs.open();
  await first.enqueue(KEY, message("one"));
  // The second tab writes before the first one's storage event reaches it.
  await second.enqueue(KEY, message("two"));
  expect(JSON.parse(tabs.data.get(KEY)!).map((item: { id: string }) => item.id)).toEqual([
    "one",
    "two",
  ]);
  await settle();
  expect(ids(first)).toEqual(["one", "two"]);

  await second.remove(KEY, "one");
  await first.enqueue(KEY, message("three"));
  await settle();
  expect(ids(first)).toEqual(["two", "three"]);
  expect(ids(second)).toEqual(["two", "three"]);

  second.clear();
  await first.claim(KEY, "two");
  await settle();
  expect(tabs.data.has(KEY)).toBe(false);
  expect(ids(first)).toEqual([]);
});

it("lets exactly one tab take a message to send it", async () => {
  const tabs = browserTabs();
  const first = tabs.open();
  const second = tabs.open();
  await first.enqueue(KEY, message("one"));
  const [mine, theirs] = await Promise.all([first.claim(KEY, "one"), second.claim(KEY, "one")]);
  expect([Boolean(mine), Boolean(theirs)]).toEqual([true, false]);
  await settle();
  // While the first tab sends, the second can neither edit nor delete the message.
  expect(second.claimed(second.read(KEY)[0]!)).toBe(true);
  expect(await second.take(KEY, "one")).toBeNull();
  expect(await second.remove(KEY, "one")).toBe(false);

  await first.settle(KEY, "one", "sent");
  await settle();
  expect(ids(second)).toEqual([]);
  expect(await second.claim(KEY, "one")).toBeNull();
});

it("frees a closed tab's message, and asks again for the files only that tab held", async () => {
  const tabs = browserTabs();
  const first = tabs.open();
  const second = tabs.open();
  const photo = new File(["x"], "photo.png", { type: "image/png" });
  await first.enqueue(KEY, message("photo"), [photo]);
  await first.enqueue(KEY, message("words"));
  await first.claim(KEY, "words");
  await settle();
  const [withFile, words] = second.read(KEY);
  expect(first.files(withFile!)).toEqual({ state: "ready", files: [photo] });
  expect(second.files(withFile!)).toEqual({ state: "elsewhere" });
  expect(second.claimed(words!)).toBe(true);
  const changed = vi.fn();
  second.subscribe(KEY, changed);

  first.close();
  await settle();
  expect(changed).toHaveBeenCalled();
  expect(second.files(second.read(KEY)[0]!)).toEqual({ state: "lost" });
  expect(await second.claim(KEY, "words")).not.toBeNull();
});

it("keeps each chat and each person apart", async () => {
  const tab = browserTabs().open();
  await tab.enqueue(KEY, message("mine"));
  expect(ids(tab, chatQueueKey("user-1", "bot:a:t2"))).toEqual([]);
  expect(ids(tab, chatQueueKey("user-1", "group:g"))).toEqual([]);
  expect(ids(tab, chatQueueKey("user-2", "bot:a:t1"))).toEqual([]);
});

it("leaves nothing of a Reserved chat's queue on this browser after sign-out", async () => {
  const key = chatQueueKey("user-1", "bot:reserved:t9");
  const store = chatQueueStore();
  await store.enqueue(key, message("riservato", "Contratto cliente"), [new File(["x"], "a.pdf")]);
  expect(localStorage.getItem(key)).toContain("Contratto cliente");
  const queued = store.read(key)[0]!;

  clearComposerDrafts();

  expect(localStorage.getItem(key)).toBeNull();
  expect(store.read(key)).toEqual([]);
  expect(store.files(queued)).toEqual({ state: "lost" });
  vi.resetModules();
  const reloaded = await import("./koala-chat-queue");
  expect(reloaded.chatQueueStore().read(key)).toEqual([]);
});

it("skips a damaged record instead of failing the chat", () => {
  localStorage.setItem(KEY, '[{"id":1},null,{"id":"ok","text":"hi","target":{"userId":"u"}}]');
  const store = createChatQueueStore({ storage: localStorage, locks: null });
  expect(ids(store)).toEqual(["ok"]);
  localStorage.removeItem(KEY);
});
