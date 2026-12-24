import { expect, it } from "vitest";
import type { LiveThreadSnapshot, ThreadSnapshotEvent } from "../threads/thread-snapshot-events.js";
import { reduceThreadSnapshot } from "../threads/thread-snapshot-events.js";
import { createCallAnswerSpeech } from "./secondfire-answer-speech.js";

const RUN = "run-1";
const progress = (payload: Record<string, unknown>): ThreadSnapshotEvent => ({
  type: "thread.progress",
  botId: "bot-1",
  runId: RUN,
  payload,
});
const writes = (text: string) =>
  progress({ delta: text, streaming: true, shown: true, answer: "writing" });
const completes = (text = "") =>
  progress({ delta: text, streaming: true, shown: true, answer: "complete" });
const withdraws = progress({ reset: true, text: "" });
const lands = (text: string): ThreadSnapshotEvent => ({
  type: "thread.message.created",
  botId: "bot-1",
  runId: RUN,
  payload: { messageId: "reply-1", role: "bot", blocks: [{ kind: "text", text }] },
});

function call() {
  let thread: LiveThreadSnapshot = {
    threadId: "thread-1",
    olderCursor: null,
    messages: [],
    run: { id: RUN, status: "running" },
  };
  const speech = createCallAnswerSpeech();
  return {
    speech,
    withdrawn: () => speech.withdrawn(thread.messages, RUN),
    seal: () => speech.seal(thread.messages, RUN),
    hear(...events: ThreadSnapshotEvent[]) {
      for (const event of events) thread = reduceThreadSnapshot(thread, event) ?? thread;
      return speech.take(thread.messages, RUN);
    },
  };
}

it("says a complete answer to its last word before it is saved, however long it is", () => {
  const { speech, hear } = call();
  expect(hear(writes("You have two meetings. The first is at"))).toBe("You have two meetings.");
  expect(speech.whole(RUN)).toBe(false);
  const long = `${"a very long story ".repeat(30)}ends.`;
  expect(hear(completes(` ten. ${long} See you`))).toBe(`The first is at ten. ${long} See you`);
  expect(speech.whole(RUN)).toBe(true);
  expect(hear()).toBe("");
  const reply = `You have two meetings. The first is at ten. ${long} See you`;
  expect(speech.finish(RUN, reply, "reply-1")).toBe("");
});

it("still says what the saved reply adds to a complete answer", () => {
  const { speech, hear } = call();
  hear(completes("It is booked."));
  expect(speech.finish(RUN, "It is booked. The receipt is attached.", "reply-1")).toBe(
    "The receipt is attached.",
  );
});

it("withdraws an answer the bot took back, and says the new one from its start", () => {
  const { hear, withdrawn } = call();
  hear(writes("Friday is free. Shall I"));
  expect(withdrawn()).toBe(false);
  hear(withdraws);
  expect(withdrawn()).toBe(true);
  expect(withdrawn()).toBe(false);
  expect(hear(completes("Friday is free. But only until noon."))).toBe(
    "Friday is free. But only until noon.",
  );
});

it("does not take a saved answer, or one still growing, for a withdrawn one", () => {
  const { hear, withdrawn } = call();
  hear(writes("Friday is free. Shall I"));
  hear(writes(" book it?"));
  expect(withdrawn()).toBe(false);
  hear(lands("Friday is free. Shall I book it?"));
  expect(withdrawn()).toBe(false);
});

it("says nothing more of an answer the caller cut off, until they have spoken", () => {
  const { speech, hear, seal } = call();
  hear(writes("One. Two"));
  seal();
  expect(hear(writes(". Three. Four"))).toBe("");
  expect(hear(completes("."))).toBe("");
  expect(speech.finish(RUN, "One. Two. Three. Four.", "reply-1")).toBe("");

  const steered = call();
  steered.hear(writes("One. Two"));
  steered.seal();
  steered.speech.callerSpoke();
  expect(steered.speech.finish(RUN, "One. Two. Your new question is answered.", "reply-1")).toBe(
    "Your new question is answered.",
  );
});

it("says the saved reply whole when saying it early failed", () => {
  const { speech, hear } = call();
  hear(completes("It is booked."));
  speech.forget(RUN);
  expect(hear()).toBe("");
  expect(speech.finish(RUN, "It is booked.", "reply-1")).toBe("It is booked.");
});

it("leaves the replies of an older server to the usual rules", () => {
  const { speech, hear, withdrawn } = call();
  const shown = (text: string) => progress({ delta: text, streaming: true, shown: true });
  expect(hear(shown("One. Two"))).toBe("One.");
  hear(withdraws);
  expect(withdrawn()).toBe(false);
  expect(speech.whole(RUN)).toBe(false);
  expect(speech.finish(RUN, "One. Two.", "reply-1")).toBe("Two.");
});
