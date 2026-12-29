import type { MessageBlock } from "@secondfire/contracts";
import { isQuestionAskBlock } from "../asks/ask-replies.js";

// Embeddings, overrides and isolates draw the letters after them backwards. The left and right
// marks that ordinary Hebrew and Arabic text carries only place punctuation, so they stay.
const REVERSING = /[\u202A-\u202E\u2066-\u2069]/g;
// A mark a server already drew. A typed `\u{` arrives from there as `\u{5c}u{`.
const DRAWN = /(?<!\\u\{5c\})\\u\{(?:202[a-e]|206[6-9])\}/;
const DRAWN_LENGTH = "\\u{202e}".length;

/** Draws the marks that reverse text as `\u{…}`. For display only: never store or send it. */
export function showReversingMarks(text: string): string {
  return text.replace(REVERSING, (mark) => `\\u{${mark.charCodeAt(0).toString(16)}}`);
}

/** The selection a field had before an edit, in the positions of what it showed. */
type FieldSelection = { start: number; end: number };

/** How much of the start and of the end an edit left alone. */
function editedSpan(shown: string, next: string, before?: FieldSelection, caret?: number) {
  // A selection that was replaced says it all, even when the new text repeats the old.
  if (
    before &&
    before.end > before.start &&
    next.length >= before.start + shown.length - before.end &&
    next.startsWith(shown.slice(0, before.start)) &&
    next.endsWith(shown.slice(before.end))
  )
    return [before.start, shown.length - before.end] as const;
  const shortest = Math.min(shown.length, next.length);
  let prefix = 0;
  while (prefix < shortest && shown[prefix] === next[prefix]) prefix++;
  let suffix = 0;
  while (suffix < shortest && shown[shown.length - 1 - suffix] === next[next.length - 1 - suffix])
    suffix++;
  if (prefix + suffix <= shortest) return [prefix, suffix] as const;
  // The edit can be read at several places, as in a run of the same letter.
  const hint =
    caret === undefined ? before?.start : caret - Math.max(0, next.length - shown.length);
  const start = Math.min(prefix, Math.max(shortest - suffix, hint ?? prefix));
  return [start, shortest - start] as const;
}

/**
 * The new value of a field displayed through `showReversingMarks(current)`. Only the edited span
 * is taken from the field, so every character the person did not touch keeps its bytes: a real
 * mark stays real and a code written as text stays text. What was typed or pasted is kept as it
 * is. `before` and `caret` (the cursor after the edit) say which span changed when the text alone
 * cannot, as between two identical codes. A field may report them late, so they only choose
 * between readings the text allows.
 */
export function editedWithMarks(
  current: string,
  next: string,
  before?: FieldSelection,
  caret?: number,
): string {
  const shown = showReversingMarks(current);
  if (shown === current) return next;
  const [prefix, suffix] = editedSpan(shown, next, before, caret);
  const inserted = next.slice(prefix, next.length - suffix);
  const removedEnd = shown.length - suffix;

  // Map the replaced span back to the stored text. A mark touched at all goes as a whole.
  let start = current.length;
  let end = current.length;
  let position = 0;
  for (let index = 0; index < current.length; index++) {
    const width = showReversingMarks(current[index]!).length;
    if (start === current.length && position + width > prefix) start = index;
    if (position >= removedEnd) {
      end = index;
      break;
    }
    position += width;
  }
  // Typing inside a code moves past its mark instead of replacing it.
  if (prefix === removedEnd) start = end;
  return current.slice(0, start) + inserted + current.slice(end);
}

/** Whether a value holds a mark itself. A code written as text is only text. */
export function hasReversingMarks(value: unknown): boolean {
  if (typeof value === "string") return value.search(REVERSING) >= 0;
  return (
    typeof value === "object" && value !== null && Object.values(value).some(hasReversingMarks)
  );
}

// Approval cards arrive with the server's codes in their title and detail.
function hasDrawnMarks(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const { approvalEffectId, text, detail } = value as Record<string, unknown>;
  if (
    approvalEffectId &&
    [text, detail].some((part) => typeof part === "string" && DRAWN.test(part))
  )
    return true;
  return Object.values(value).some(hasDrawnMarks);
}

/** The first `end` characters of a text, without leaving part of a code behind. */
export function cutWholeMarks(text: string, end: number): string {
  const start = text.lastIndexOf("\\u{", end - 1);
  const code =
    start < 0
      ? undefined
      : /^\\u\{[0-9a-f]{1,6}\}/.exec(text.slice(start, start + DRAWN_LENGTH + 2));
  return text.slice(0, code && start + code[0].length > end ? start : end);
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

/**
 * Whether what the server sent (a card, a message's blocks, a mail to review) holds a mark anywhere
 * a person can read it. Pass it as stored: a display copy no longer tells marks from typed codes.
 */
export function askHasReversingMarks(value: unknown): boolean {
  if (hasDrawnMarks(value)) return true;
  if (typeof value !== "object" || value === null) return false;
  if (!("kind" in value) || value.kind !== "ask") return hasReversingMarks(value);
  const { answer, answerMessageId, ...read } = value as Record<string, unknown>;
  return hasReversingMarks(read);
}

// A lock screen or banner has no card around it, so one line carries both languages.
const PREVIEW_WARNING = "⚠ Segni invisibili · Invisible characters";

/** The title and body of any notification or one-line preview, warned before the content. */
export function readablePreview(
  { title, body }: { title: string; body: string },
  marked = hasReversingMarks([title, body]),
): { title: string; body: string } {
  if (!marked) return { title, body };
  return {
    title: showReversingMarks(title),
    body: [PREVIEW_WARNING, showReversingMarks(body)].filter(Boolean).join("\n"),
  };
}

const WARNINGS = {
  en: "Warning: invisible characters can reverse this text. They now show as codes.",
  it: "Attenzione: segni invisibili possono rovesciare questo testo. Ora li vedi come codici.",
};

export function reversingMarksWarning(locale: string): string {
  return locale.toLowerCase().startsWith("it") ? WARNINGS.it : WARNINGS.en;
}
