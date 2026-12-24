import type { CallExchange } from "./call-session.js";
import type { HeardReply } from "./secondfire-cut-nonce.js";
import { wordsHeard } from "./secondfire-cut-nonce.js";
import { toUtterances } from "./speech-text.js";

/** Italian words that stop a reply on their own, next to those the original knows. */
export const ITALIAN_INTERRUPT_WORDS = [
  "aspetta",
  "aspetti",
  "ferma",
  "fermati",
  "basta",
  "alt",
  "scusa",
  "scusi",
];

/** How fast a voice speaks, on the slow side: less is taken for heard, never more. */
const HEARD_CHARS_PER_SECOND = 13;

/**
 * What the caller heard of the reply on the last line of a call. The line shows the whole text
 * as soon as it is said, so when the caller cuts in, the rest must not stand as said.
 */
export function createHeardSpeech() {
  let line = -1;
  let whole: string[] = [];
  let current: { text: string; since: number } | undefined;
  let cutOff: HeardReply | undefined;
  const clear = () => {
    cutOff = undefined;
    line = -1;
    whole = [];
    current = undefined;
  };

  return {
    /** A new call, or another reply in place of the last one. */
    clear,

    /** The voice starts this part of the reply, once the one before it has ended. */
    starts(exchanges: readonly CallExchange[], text: string): void {
      if (line !== exchanges.length - 1) clear();
      line = exchanges.length - 1;
      if (current?.text === text) return;
      if (current) whole.push(current.text);
      current = { text, since: Date.now() };
    },

    /** The transcript with its last reply, saved as `messageId`, as far as it was heard. */
    cut(exchanges: readonly CallExchange[], messageId?: string): CallExchange[] {
      const last = exchanges.at(-1);
      if (last?.role !== "bot") return [...exchanges];
      const before = exchanges.slice(0, -1);
      const saying = line === before.length ? current : undefined;
      const earlier = whole.map((text) => `${text} `).join("");
      const said = saying ? earlier + saying.text : "";
      const chars = saying
        ? earlier.length +
          Math.floor(((Date.now() - saying.since) / 1_000) * HEARD_CHARS_PER_SECOND)
        : 0;
      const text = wordsHeard(said, chars);
      cutOff =
        messageId && saysReply(said, last.text)
          ? { messageId, chars: text ? Math.min(chars, said.length) : 0 }
          : undefined;
      return text ? [...before, { role: "bot", text }] : before;
    },

    /** The reply the caller cut off, for the server to tell the bot; given once. */
    takeCut(): HeardReply | undefined {
      const cut = cutOff;
      cutOff = undefined;
      return cut;
    },
  };
}

/** A long reply may be said in short, in words that mark no place in the reply itself. */
function saysReply(said: string, reply: string): boolean {
  const whole = toUtterances(reply).join(" ");
  return whole.startsWith(said) || said.startsWith(whole);
}
