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
import type { ChatQueueStore } from "../../../lib/composer/koala-chat-queue";
import {
  chatQueueKey,
  createChatQueueStore,
  koalaFirstFrame,
} from "../../../lib/composer/koala-chat-queue";
import type { PendingAttachment } from "../chat/chat-shared";
import type { KoalaQueueComposer, KoalaQueuedSend } from "./koala-chat-queue";
import { useKoalaChatQueue } from "./koala-chat-queue";

const USER = "user-1";
let root: ReturnType<typeof createRoot>;
let queue: ReturnType<typeof useKoalaChatQueue>;
let store: ChatQueueStore;
let composer: KoalaQueueComposer & { sendMessage: ReturnType<typeof vi.fn> };
let chat: {
  draftKey: string;
  threadId: string;
  snapshot: ThreadSnapshot | null;
  teaching?: boolean;
};

function snapshot(threadId: string, status: string | null): ThreadSnapshot {
  const runs = status ? [{ id: `run-${threadId}`, status, botId: "bot-a" }] : [];
  return { threadId, run: runs[0] ?? null, activeRuns: runs, messages: [] } as never;
}

function Harness() {
  queue = useKoalaChatQueue({
    composer,
    userId: USER,
    chat: { botId: "bot-a" },
    teaching: false,
    ...chat,
    store,
  });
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
  store
    .read(chatQueueKey(USER, null, chat.draftKey))
    .map((item) => [item.id, item.failed ?? false]);
const sent = () => composer.sendMessage.mock.calls.map((call) => call[2]);
const koalaOf = (index: number) => composer.sendMessage.mock.calls[index]?.[4] as KoalaQueuedSend;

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
  store = createChatQueueStore(sessionStorage);
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  clearComposerDrafts();
  sessionStorage.clear();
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

  // Words written during the turn the batch started wait for its end.
  chat.snapshot = snapshot("t1", "running");
  await render();
  await type("third");
  expect(sent()).toEqual(["first", "second"]);
  expect(queued()).toEqual([["third", false]]);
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
  expect(composer.onAttachmentPick).toHaveBeenCalledWith([photo], true);
  expect(sent()).toEqual([]);
});

it("keeps a message queued with its files when the composer cannot take them back", async () => {
  const photo = new File(["x"], "photo.png", { type: "image/png" });
  composer.activePendingAttachments = [{ id: "p1", threadKey: chat.draftKey, file: photo }];
  await render();
  await type("with photo");
  composer.activePendingAttachments = [];
  // The composer already holds as many files as a message can carry.
  vi.mocked(composer.onAttachmentPick).mockReturnValueOnce(false);
  writeComposerDraft(chat.draftKey, "draft");

  await act(async () => queue.edit(queue.items[0]!));
  await settle();

  expect(queued()).toEqual([["with photo", false]]);
  expect(store.files(queue.items[0]!)).toEqual({ state: "ready", files: [photo] });
  expect(readComposerDraft(chat.draftKey)).toBe("draft");
});

it("sends each message to the chat it was written in, with its files and nothing armed since", async () => {
  const photo = new File(["x"], "photo.png", { type: "image/png" });
  composer.activePendingAttachments = [{ id: "p1", threadKey: chat.draftKey, file: photo }];
  await render();
  await type("with photo");
  composer.activePendingAttachments = [];
  chat.snapshot = snapshot("t1", null);
  await render();
  const koala = koalaOf(0);
  expect(koala).toMatchObject({ botId: "bot-a", threadId: "t1", armed: { target: null } });
  expect(koala.attachments.map((attachment) => attachment.file)).toEqual([photo]);
});

it("keeps a failed message in its place and waits for the person before sending past it", async () => {
  await render();
  for (const text of ["one", "two", "three"]) await type(text);
  composer.sendMessage.mockResolvedValueOnce(false);
  await act(async () => queue.sendNow(queue.items[1]!));
  await settle();
  expect(queued()).toEqual([
    ["one", false],
    ["two", true],
    ["three", false],
  ]);

  chat.snapshot = snapshot("t1", null);
  await render();
  expect(sent()).toEqual(["two", "one"]);
  expect(queued()).toEqual([
    ["two", true],
    ["three", false],
  ]);
  // A message written now still waits behind the failed one.
  await type("four");
  expect(sent()).toEqual(["two", "one"]);

  await act(async () => queue.sendNow(queue.items[0]!));
  await settle();
  // The retry reuses the message's nonce, so the server cannot store it twice.
  expect(sent()).toEqual(["two", "one", "two", "three", "four"]);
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

it("keeps, and never sends, a message written by someone else or for another chat", async () => {
  const key = chatQueueKey(USER, null, chat.draftKey);
  const words = { mentions: [], bindings: [] };
  store.enqueue(key, {
    ...words,
    id: "other-person",
    text: "a",
    draft: "a",
    target: { userId: "user-2", spaceId: null, botId: "bot-a", threadId: "t1" },
  });
  store.enqueue(key, {
    ...words,
    id: "other-bot",
    text: "b",
    draft: "b",
    target: { userId: USER, spaceId: null, botId: "bot-b", threadId: "t1" },
  });
  chat.snapshot = snapshot("t1", null);
  await render();
  await act(async () => queue.sendNow(queue.items[1]!));
  await settle();
  expect(sent()).toEqual([]);
  expect(queued()).toEqual([
    ["other-person", false],
    ["other-bot", false],
  ]);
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

it("sends a message once when Send now and the end of the turn meet", async () => {
  const answer = deferred<boolean>();
  composer.sendMessage.mockImplementationOnce(() => answer.promise);
  await render();
  await type("one");
  await type("two");
  await act(async () => {
    void queue.sendNow(queue.items[0]!);
  });
  // The turn ends while Send now is still out; a second Send now is refused too.
  chat.snapshot = snapshot("t1", "completed");
  await render();
  await act(async () => queue.sendNow(queue.items[0]!));
  expect(sent()).toEqual(["one"]);
  await act(async () => answer.resolve(true));
  await settle();
  expect(sent()).toEqual(["one", "two"]);
  expect(queued()).toEqual([]);
});

it("waits while a skill is taught and while the chat shows its first frame from memory", async () => {
  await render();
  await type("one");
  chat.teaching = true;
  chat.snapshot = snapshot("t1", null);
  await render();
  await act(async () => queue.sendNow(queue.items[0]!));
  expect(sent()).toEqual([]);

  // Reopened: the cache or the space's saved start paints first, the live snapshot follows.
  chat.teaching = false;
  chat.snapshot = koalaFirstFrame(snapshot("t1", null));
  await render();
  expect(sent()).toEqual([]);
  chat.snapshot = snapshot("t1", null);
  await render();
  expect(sent()).toEqual(["one"]);
});

it("asks the model's picture question on the queued message's own row and waits on it", async () => {
  composer.sendMessage.mockImplementationOnce(async (...args: unknown[]) => {
    (args[4] as KoalaQueuedSend).onImageConfirmation();
    return false;
  });
  await render();
  await type("look at this");
  await type("after it");
  chat.snapshot = snapshot("t1", null);
  await render();
  expect(sent()).toEqual(["look at this"]);
  expect(queue.items[0]?.picture).toBe(true);
  expect(queued()).toEqual([
    ["look at this", true],
    ["after it", false],
  ]);

  // Sending another message first leaves the question on its own row.
  await act(async () => queue.sendNow(queue.items[1]!));
  await settle();
  expect(queue.items.map((item) => [item.id, item.picture ?? false])).toEqual([
    ["look at this", true],
  ]);

  await act(async () => queue.sendAsFile(queue.items[0]!));
  await settle();
  expect(composer.sendMessage.mock.calls[2]?.slice(0, 4)).toEqual([
    "look at this",
    [],
    "look at this",
    "file",
  ]);
  expect(sent()).toEqual(["look at this", "after it", "look at this"]);
  expect(queued()).toEqual([]);
});

it("never answers the bot's question with queued words, and sends a typed answer past a stuck one", async () => {
  await render();
  await type("one");
  await type("two");
  // The bot asks the person something: the queued words were written before the question.
  chat.snapshot = snapshot("t1", "waiting_input");
  await render();
  expect(sent()).toEqual([]);

  // The first message is stuck; what the person types now is the answer, and goes at once.
  store.settle(chatQueueKey(USER, null, chat.draftKey), "one", "failed");
  expect(await type("answer")).toBe(true);
  expect(sent()).toEqual(["answer"]);
  expect(queued()).toEqual([
    ["one", true],
    ["two", false],
  ]);
});

it("sends nothing by hand while the chat shows its first frame from memory", async () => {
  await render();
  await type("one");
  store.settle(chatQueueKey(USER, null, chat.draftKey), "one", "picture");
  await type("two");
  chat.snapshot = koalaFirstFrame(snapshot("t1", null));
  await render();
  expect(queue.live).toBe(false);
  await act(async () => queue.sendAsFile(queue.items[0]!));
  await act(async () => queue.sendNow(queue.items[1]!));
  expect(sent()).toEqual([]);

  chat.snapshot = snapshot("t1", "running");
  await render();
  await act(async () => queue.sendNow(queue.items[1]!));
  await settle();
  expect(sent()).toEqual(["two"]);
});

it("keeps each edited message's nonce for its own chat, whatever another chat sends", async () => {
  const first = { draftKey: "bot:bot-a:t1", threadId: "t1" };
  const second = { draftKey: "bot:bot-a:t2", threadId: "t2" };
  await render();
  await type("for-one", "one-queued");
  await act(async () => queue.edit(queue.items[0]!));
  chat = { ...second, snapshot: snapshot("t2", "running") };
  await render();
  await type("for-two", "two-queued");
  await act(async () => queue.edit(queue.items[0]!));

  // Back in the first chat its unchanged words go as its message; the answer is lost again.
  chat = { ...first, snapshot: snapshot("t1", null) };
  await render();
  composer.sendMessage.mockResolvedValueOnce(false);
  await type("for-one", "one-composer");
  // The second chat's unchanged words are still its own message too.
  chat = { ...second, snapshot: snapshot("t2", null) };
  await render();
  await type("for-two", "two-composer");
  // The first chat's composer retries its send with its own nonce.
  chat = { ...first, snapshot: snapshot("t1", null) };
  await render();
  await type("for-one", "one-composer");

  expect(sent()).toEqual(["one-queued", "two-queued", "one-queued"]);
});

it("tells the server which question cards were on screen when queued words left", async () => {
  await render();
  await type("one");
  await type("two");
  chat.snapshot = snapshot("t1", null);
  composer.sendMessage.mockResolvedValueOnce(false);
  await render();
  expect(koalaOf(0).questionsOnScreen).toEqual([]);

  // With a question on screen, Send now is the person's choice to answer that one, and no other.
  const card = (id: string, runId: string, status: string) => ({
    id,
    runId,
    role: "assistant",
    blocks: [{ kind: "ask", text: "Which city?", status }],
  });
  chat.snapshot = {
    ...snapshot("t1", "waiting_input"),
    messages: [
      card("asked-before", "run-t1", "answered"),
      card("asking", "run-t1", "pending"),
      card("left-by-an-ended-run", "run-old", "pending"),
    ],
  } as never;
  await render();
  await act(async () => queue.sendNow(queue.items[0]!));
  await settle();
  expect(sent()).toEqual(["one", "one"]);
  expect(koalaOf(1).questionsOnScreen).toEqual(["asking"]);
});
