import type { CallExchange } from "./call-session.js";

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
/** Enough of its end for the bot to find where it was cut off. */
const HEARD_SENT_MAX = 300;

/**
 * What the caller heard of the reply on the last line of a call. The line shows the whole text
 * as soon as it is said, so when the caller cuts in, the rest must not stand as said.
 */
export function createHeardSpeech() {
  let line = -1;
  let whole: string[] = [];
  let current: { text: string; since: number } | undefined;
  let cutAfter: string | undefined;
  const clear = () => {
    cutAfter = undefined;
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

    /** The transcript with its last reply as far as it was heard. */
    cut(exchanges: readonly CallExchange[]): CallExchange[] {
      const last = exchanges.at(-1);
      if (last?.role !== "bot") return [...exchanges];
      cutAfter = "";
      const before = exchanges.slice(0, -1);
      if (line !== before.length || !current) return before;
      const chars = Math.floor(((Date.now() - current.since) / 1_000) * HEARD_CHARS_PER_SECOND);
      const words = current.text.slice(0, chars);
      // A word cut in the middle was not heard.
      const part = chars < current.text.length ? words.replace(/\S*$/, "") : words;
      const text = [...whole, part]
        .join(" ")
        .trim()
        .replace(/[.,;:!?…]+$/, "");
      if (text) cutAfter = `${text}…`;
      return text ? [...before, { role: "bot", text: `${text}…` }] : before;
    },

    /** What was heard of the reply the caller cut off, for the bot; given once. */
    takeCut(): string | undefined {
      const text = cutAfter?.slice(-HEARD_SENT_MAX);
      cutAfter = undefined;
      return text;
    },
  };
}
