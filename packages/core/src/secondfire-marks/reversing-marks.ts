import type { MessageBlock } from "@secondfire/contracts";
import { isQuestionAskBlock } from "../asks/ask-replies.js";

// Embeddings, overrides and isolates draw the letters after them backwards. The left and right
// marks that ordinary Hebrew and Arabic text carries only place punctuation, so they stay.
const REVERSING = /[\u202A-\u202E\u2066-\u2069]/g;
const SHOWN = /\\u\{(202[a-e]|206[6-9])\}/g;
// Either a mark itself or one a server already drew. A typed `\u{` arrives as `\u{5c}u{`.
const PRESENT = /[\u202A-\u202E\u2066-\u2069]|(?<!\\u\{5c\})\\u\{(?:202[a-e]|206[6-9])\}/;

/** Draws the marks that reverse text as `\u{…}`. For display only: never store or send it. */
export function showReversingMarks(text: string): string {
  return text.replace(REVERSING, (mark) => `\\u{${mark.charCodeAt(0).toString(16)}}`);
}

/** Puts marks back after an edit of a field that shows them, so the value keeps its bytes. */
export function restoreReversingMarks(text: string): string {
  return text.replace(SHOWN, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
}

/** `onChange` text of a field displayed through `showReversingMarks(current)`. */
export function editedWithMarks(current: string, next: string): string {
  return showReversingMarks(current) === current ? next : restoreReversingMarks(next);
}

export function hasReversingMarks(value: unknown): boolean {
  if (typeof value === "string") return PRESENT.test(value);
  return (
    typeof value === "object" && value !== null && Object.values(value).some(hasReversingMarks)
  );
}

/** A display copy with every string marked. The same object comes back when nothing changes. */
export function showReversingMarksIn<T>(value: T): T {
  if (typeof value === "string") return showReversingMarks(value) as T;
  if (typeof value !== "object" || value === null) return value;
  let changed = false;
  const entries = Object.entries(value).map(([key, item]) => {
    const shown = showReversingMarksIn(item);
    changed ||= shown !== item;
    return [key, shown] as const;
  });
  if (!changed) return value;
  return (
    Array.isArray(value) ? entries.map(([, item]) => item) : Object.fromEntries(entries)
  ) as T;
}

type AskBlock = Extract<MessageBlock, { kind: "ask" }>;

/**
 * The card a person reads. Fields a client sends back (drafts, instructions, settings, the chosen
 * answer and a question's option labels, which match typed answers) stay exactly as stored.
 */
export function readableAsk<T extends MessageBlock>(block: T): T {
  if (block.kind !== "ask") return block;
  const ask: AskBlock = block;
  const { outgoingDraft, instructionUpdate, settingsUpdate, answer, otherAnswer, ...shown } = ask;
  const marked = showReversingMarksIn(shown);
  if (marked === shown) return block;
  return {
    ...block,
    ...marked,
    ...(isQuestionAskBlock(ask) ? { actions: ask.actions } : {}),
  };
}

/** Whether a card, shown or stored, holds a mark anywhere a person can read it. */
export function askHasReversingMarks(block: MessageBlock): boolean {
  if (block.kind !== "ask") return hasReversingMarks(block);
  const { answer, answerMessageId, ...read } = block;
  return hasReversingMarks(read);
}

const WARNINGS = {
  en: "Warning: invisible characters can reverse this text. They now show as codes.",
  it: "Attenzione: segni invisibili possono rovesciare questo testo. Ora li vedi come codici.",
};

export function reversingMarksWarning(locale: string): string {
  return locale.toLowerCase().startsWith("it") ? WARNINGS.it : WARNINGS.en;
}
