// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import { clearComposerDrafts } from "./composer-draft";
import {
  chatQueueKey,
  enqueueChatMessage,
  markQueuedChatMessageFailed,
  queuedChatFiles,
  readChatQueue,
  removeQueuedChatMessage,
} from "./koala-chat-queue";

const message = (id: string, text = id) => ({
  id,
  text,
  mentions: [],
  draft: text,
  bindings: [],
});

afterEach(() => {
  clearComposerDrafts();
  vi.resetModules();
});

it("keeps messages in the order they were written", () => {
  const key = chatQueueKey("user-1", "bot:a:t1");
  enqueueChatMessage(key, message("one"));
  enqueueChatMessage(key, message("two"));
  enqueueChatMessage(key, message("three"));
  removeQueuedChatMessage(key, "two");
  expect(readChatQueue(key).map((item) => item.id)).toEqual(["one", "three"]);
});

it("puts a failed send back at the head, where the queue waits on it", () => {
  const key = chatQueueKey("user-1", "bot:a:t1");
  enqueueChatMessage(key, message("one"));
  enqueueChatMessage(key, message("two"));
  markQueuedChatMessageFailed(key, "two");
  expect(readChatQueue(key).map((item) => [item.id, item.failed ?? false])).toEqual([
    ["two", true],
    ["one", false],
  ]);
});

it("survives a reload without its files, which then must be attached again", async () => {
  const key = chatQueueKey("user-1", "bot:a:t1");
  const photo = new File(["x"], "photo.png", { type: "image/png" });
  enqueueChatMessage(key, message("with-file"), [photo]);
  enqueueChatMessage(key, message("words"));
  expect(queuedChatFiles(readChatQueue(key)[0]!)).toEqual([photo]);

  vi.resetModules();
  const reloaded = await import("./koala-chat-queue");
  const [withFile, words] = reloaded.readChatQueue(key);
  expect(withFile).toMatchObject({ id: "with-file", attachmentNames: ["photo.png"] });
  expect(reloaded.queuedChatFiles(withFile!)).toBeNull();
  expect(reloaded.queuedChatFiles(words!)).toEqual([]);
});

it("keeps each chat and each person apart", () => {
  enqueueChatMessage(chatQueueKey("user-1", "bot:a:t1"), message("mine"));
  expect(readChatQueue(chatQueueKey("user-1", "bot:a:t2"))).toEqual([]);
  expect(readChatQueue(chatQueueKey("user-1", "group:g"))).toEqual([]);
  expect(readChatQueue(chatQueueKey("user-2", "bot:a:t1"))).toEqual([]);
});

it("leaves nothing of a Reserved chat's queue on this browser after sign-out", async () => {
  const key = chatQueueKey("user-1", "bot:reserved:t9");
  enqueueChatMessage(key, message("riservato", "Contratto cliente"), [new File(["x"], "a.pdf")]);
  expect(localStorage.getItem(key)).toContain("Contratto cliente");
  const queued = readChatQueue(key)[0]!;

  clearComposerDrafts();

  expect(localStorage.getItem(key)).toBeNull();
  expect(readChatQueue(key)).toEqual([]);
  expect(queuedChatFiles(queued)).toBeNull();
  vi.resetModules();
  const reloaded = await import("./koala-chat-queue");
  expect(reloaded.readChatQueue(key)).toEqual([]);
});

it("skips a damaged record instead of failing the chat", async () => {
  const key = chatQueueKey("user-1", "bot:a:t1");
  localStorage.setItem(key, '[{"id":1},null,{"id":"ok","text":"hi"}]');
  vi.resetModules();
  const fresh = await import("./koala-chat-queue");
  expect(fresh.readChatQueue(key).map((item) => item.id)).toEqual(["ok"]);
});
