import type { MessageBlock } from "@rakazo/contracts";
import { progressMessageId } from "../messages/events.js";
import { createCallReplySpeech } from "./call-reply-speech.js";
import { sentenceKey, splitSentences } from "./speech-text.js";

type Messages = Parameters<ReturnType<typeof createCallReplySpeech>["take"]>[0];

/**
 * What a call says of a reply, and when. The original tracker says the finished sentences of a
 * reply while it is written. This one adds what an answer marked by the server allows:
 * a complete answer is said to its last word without waiting until it is saved, and an answer
 * the bot took back is reported, so the call stops saying it. Without the marks of the server
 * it does what the original does.
 */
export function createCallAnswerSpeech() {
  const speech = createCallReplySpeech();
  /** The sentences said of a marked answer that is not saved yet. */
  let early: { runId: string; said: string[] } | undefined;
  /** The run whose complete answer has been said, with all its sentences. */
  let whole: { runId: string; keys: Set<string> } | undefined;
  /** The run whose reply is only said once saved, because saying it early failed. */
  let failedRunId: string | undefined;
  /** The run the caller cut off and has not answered yet. */
  let cutRunId: string | undefined;

  /** What a saved reply adds to the whole answer already said. */
  const added = (text: string, keys: Set<string>) =>
    splitSentences(text)
      .filter((sentence) => sentenceKey(sentence) && !keys.has(sentenceKey(sentence)))
      .join(" ");

  const reset = () => {
    speech.clear();
    early = whole = undefined;
    failedRunId = cutRunId = undefined;
  };

  return {
    /** The sentences to say now, or "" for none. */
    take(messages: Messages, runId: string): string {
      if (failedRunId === runId || whole?.runId === runId) return "";
      if (cutRunId === runId) {
        // What the bot goes on writing while the caller speaks is not said later either.
        speech.seal(messages, runId);
        return "";
      }
      const live = liveMessage(messages, runId);
      const answer = live?.blocks.findLast((block) => block.kind === "progress" && block.answer);
      let fresh = speech.take(messages, runId);
      if (!live || answer?.kind !== "progress") return fresh;
      if (answer.answer === "complete") {
        const text = shownText(live.blocks);
        fresh = [fresh, speech.finish(runId, text)].filter(Boolean).join(" ");
        whole = { runId, keys: new Set(keysOf(text)) };
      }
      if (early?.runId !== runId) early = { runId, said: [] };
      early.said.push(...keysOf(fresh));
      return fresh;
    },

    /**
     * Whether the bot took back an answer the call has begun to say. Ask while the run works:
     * a run that ends without saving its answer has not taken it back. True once: the call then
     * stops saying it and waits, and what the bot writes next is said from its start.
     */
    withdrawn(messages: Messages, runId: string): boolean {
      if (early?.runId !== runId || !early.said.length) return false;
      const { said } = early;
      const live = liveMessage(messages, runId);
      if (live && keysOf(shownText(live.blocks))[0] === said[0]) return false;
      const saved = messages.some(
        (message) =>
          message !== live &&
          message.runId === runId &&
          keysOf(textOf(message.blocks)).some((key) => said.includes(key)),
      );
      if (saved) return false;
      reset();
      return true;
    },

    /** Every word of this run's answer has been handed to the voice: the turn ends with it. */
    whole: (runId: string): boolean => whole?.runId === runId,

    /** The caller cut in: nothing more of this run is said until they have spoken. */
    seal(messages: Messages, runId: string): void {
      speech.seal(messages, runId);
      cutRunId = runId;
    },

    /** The caller's turn is on its way: what this run writes from now on answers it. */
    callerSpoke(): void {
      cutRunId = undefined;
    },

    /**
     * Whether this saved reply is the answer the call has said already, to its last word. Its
     * turn ended then, so it changes nothing: the caller may be speaking, or waiting for more.
     */
    settled(runId: string, text: string): boolean {
      if (whole?.runId !== runId || added(text, whole.keys)) return false;
      early = whole = undefined;
      return true;
    },

    /** What is left to say of the saved reply. */
    finish(runId: string, text: string, messageId?: string): string {
      if (early?.runId === runId) early = undefined;
      if (cutRunId === runId) return "";
      if (whole?.runId !== runId) return speech.finish(runId, text, messageId);
      const rest = added(text, whole.keys);
      whole = undefined;
      return rest;
    },

    /** Saying this run's reply failed: it is said whole once saved. */
    forget(runId: string): void {
      speech.forget(runId);
      if (whole?.runId === runId) whole = undefined;
      if (early?.runId === runId) early = undefined;
      failedRunId = runId;
    },

    clear: reset,
  };
}

function liveMessage(messages: Messages, runId: string) {
  const id = progressMessageId({ runId });
  return messages.findLast((message) => message.id === id);
}

const keysOf = (text: string) => splitSentences(text).map(sentenceKey).filter(Boolean);

const textOf = (blocks: readonly MessageBlock[]) =>
  blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("\n");

/** The text of a live message the caller may hear, saved parts first. */
const shownText = (blocks: readonly MessageBlock[]) =>
  blocks
    .flatMap((block) =>
      block.kind === "text" || (block.kind === "progress" && block.shown) ? [block.text] : [],
    )
    .join("\n");
