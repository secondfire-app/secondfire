// @vitest-environment jsdom

import type { ThreadSnapshot } from "@rakazo/contracts";
import { deferred, flush as flushTimer } from "@rakazo/core/test-async";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  clearComposerDrafts,
  readComposerDraft,
  readComposerDraftBindings,
  writeComposerDraft,
} from "../../../lib/composer/composer-draft";
import { chatQueueKey, readChatQueue } from "../../../lib/composer/koala-chat-queue";
import type { PendingAttachment } from "../chat/chat-shared";
import type { KoalaQueueComposer } from "./koala-chat-queue";
import { useKoalaChatQueue } from "./koala-chat-queue";

const USER = "user-1";
let root: ReturnType<typeof createRoot>;
let queue: ReturnType<typeof useKoalaChatQueue>;
let composer: KoalaQueueComposer & { sendMessage: ReturnType<typeof vi.fn> };
let chat: { draftKey: string; threadId: string; snapshot: ThreadSnapshot | null };

function snapshot(threadId: string, status: string | null): ThreadSnapshot {
  const runs = status ? [{ id: `run-${threadId}`, status, botId: "bot-a" }] : [];
  return { threadId, run: runs[0] ?? null, activeRuns: runs, messages: [] } as never;
}

function Harness() {
  queue = useKoalaChatQueue({ composer, userId: USER, ...chat });
  return null;
}

async function render() {
  await act(async () => root.render(<Harness />));
  await settle();
}

async function settle() {
  await act(async () => {
    for (let index = 0; index < 20; index++) await flushTimer();
  });
}

/** Types `text` in the open chat's composer and presses Enter. */
async function type(text: string, nonce = text) {
  writeComposerDraft(chat.draftKey, text);
  let accepted = false;
  await act(async () => {
    accepted = await queue.send(text, [], nonce);
  });
  await settle();
  return accepted;
}

const queued = () =>
  readChatQueue(chatQueueKey(USER, chat.draftKey)).map((item) => [item.id, item.failed ?? false]);
const sent = () => composer.sendMessage.mock.calls.map((call) => call[2]);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  composer = {
    sendMessage: vi.fn(async () => true),
    sending: false,
    activePendingAttachments: [],
    removeAttachment: vi.fn(),
    onAttachmentPick: vi.fn(() => true),
    replyTarget: null,
  };
  chat = { draftKey: "bot:bot-a:t1", threadId: "t1", snapshot: snapshot("t1", "running") };
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  clearComposerDrafts();
  localStorage.clear();
});

it("queues what is sent while the bot answers and sends it all, in order, when the turn ends", async () => {
  await render();
  expect(await type("first")).toBe(true);
  await type("second");
  expect(sent()).toEqual([]);
  expect(queued()).toEqual([
    ["first", false],
    ["second", false],
  ]);

  const firstAnswer = deferred<boolean>();
  composer.sendMessage.mockImplementationOnce(() => firstAnswer.promise);
  chat.snapshot = snapshot("t1", "completed");
  await render();
  expect(sent()).toEqual(["first"]);
  // The first send starts the next turn; the rest of the batch still goes into it.
  chat.snapshot = snapshot("t1", "queued");
  await render();
  await act(async () => firstAnswer.resolve(true));
  await settle();

  expect(sent()).toEqual(["first", "second"]);
  expect(queued()).toEqual([]);
});

it("sends at once when the bot is idle, and while a question card waits on the person", async () => {
  chat.snapshot = snapshot("t1", "waiting_input");
  await render();
  await type("answer");
  expect(sent()).toEqual(["answer"]);
  expect(queued()).toEqual([]);
});

it("Send now delivers one message into the running turn and leaves the rest waiting", async () => {
  await render();
  await type("one");
  await type("two");
  await act(async () => queue.sendNow(queue.items[1]!));
  await settle();
  expect(sent()).toEqual(["two"]);
  expect(queued()).toEqual([["one", false]]);
});

it("Delete removes a message and Edit puts its words, chips and files back in the composer", async () => {
  const photo = new File(["x"], "photo.png", { type: "image/png" });
  const attachment: PendingAttachment = { id: "p1", threadKey: chat.draftKey, file: photo };
  composer.activePendingAttachments = [attachment];
  await render();
  writeComposerDraft(chat.draftKey, "Ask @Anna", undefined, [
    { start: 4, end: 9, mention: { kind: "bot", id: "bot-anna", name: "Anna" } },
  ]);
  await act(async () => {
    await queue.send("Ask @Anna", [], "edit-me");
  });
  expect(composer.removeAttachment).toHaveBeenCalledWith(attachment);
  composer.activePendingAttachments = [];
  await type("drop-me");

  await act(async () => queue.remove(queue.items[1]!));
  writeComposerDraft(chat.draftKey, "later @Anna", undefined, [
    { start: 6, end: 11, mention: { kind: "bot", id: "bot-anna", name: "Anna" } },
  ]);
  await act(async () => queue.edit(queue.items[0]!));
  await settle();

  expect(queued()).toEqual([]);
  expect(readComposerDraft(chat.draftKey)).toBe("Ask @Anna\nlater @Anna");
  // Both chips stay bound: the queued one and the draft's, shifted after the queued words.
  expect(readComposerDraftBindings(chat.draftKey).map(({ start, end }) => [start, end])).toEqual([
    [4, 9],
    [16, 21],
  ]);
  expect(composer.onAttachmentPick).toHaveBeenCalledWith([photo]);
  expect(sent()).toEqual([]);
});

it("sends queued files with their own message, not the composer's", async () => {
  const photo = new File(["x"], "photo.png", { type: "image/png" });
  composer.activePendingAttachments = [{ id: "p1", threadKey: chat.draftKey, file: photo }];
  await render();
  await type("with photo");
  composer.activePendingAttachments = [];
  chat.snapshot = snapshot("t1", null);
  await render();
  const attachments = composer.sendMessage.mock.calls[0]?.[4] as PendingAttachment[];
  expect(attachments.map((attachment) => attachment.file)).toEqual([photo]);
});

it("keeps a failed send at the head and waits for the person before sending the rest", async () => {
  await render();
  await type("one");
  await type("two");
  composer.sendMessage.mockResolvedValueOnce(false);
  chat.snapshot = snapshot("t1", null);
  await render();
  expect(sent()).toEqual(["one"]);
  expect(queued()).toEqual([
    ["one", true],
    ["two", false],
  ]);
  // A message written now still waits behind the failed one.
  await type("three");
  expect(sent()).toEqual(["one"]);

  await act(async () => queue.sendNow(queue.items[0]!));
  await settle();
  // The retry reuses the message's nonce, so the server cannot store it twice.
  expect(sent()).toEqual(["one", "one", "two", "three"]);
  expect(queued()).toEqual([]);
});

it("never sends a chat's queue into another chat", async () => {
  await render();
  await type("for-t1");
  // The bot moves this person to its private chat; its own snapshot is still loading.
  chat = { draftKey: "bot:bot-a:t2", threadId: "t2", snapshot: snapshot("t1", null) };
  await render();
  expect(sent()).toEqual([]);
  chat.snapshot = snapshot("t2", null);
  await render();
  expect(sent()).toEqual([]);
  expect(queue.items).toEqual([]);

  // Back in the first chat: the idle snapshot on screen is still the other chat's.
  chat = { draftKey: "bot:bot-a:t1", threadId: "t1", snapshot: snapshot("t2", null) };
  await render();
  expect(sent()).toEqual([]);
  chat.snapshot = snapshot("t1", "running");
  await render();
  expect(sent()).toEqual([]);
  chat.snapshot = snapshot("t1", null);
  await render();
  expect(sent()).toEqual(["for-t1"]);
});

it("holds a queue whose send is still in flight until it settles", async () => {
  const answer = deferred<boolean>();
  composer.sendMessage.mockImplementationOnce(() => answer.promise);
  await render();
  await type("slow");
  await type("next");
  chat.snapshot = snapshot("t1", null);
  await render();
  expect(sent()).toEqual(["slow"]);
  expect(queue.sendingId).toBe("slow");
  await act(async () => answer.resolve(true));
  await settle();
  expect(sent()).toEqual(["slow", "next"]);
});
