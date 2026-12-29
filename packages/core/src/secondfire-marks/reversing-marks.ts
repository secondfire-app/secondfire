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

/** The text without the nine marks. Only for what a person asks to edit, or pastes. */
export function stripReversingMarks(text: string): string {
  return text.replace(REVERSING, "");
}

/**
 * The next value of an editable field. A field that holds a mark is read-only, because a mark and
 * the same code written out look alike there, so it keeps its bytes. Any other field takes what
 * the control holds, without the marks a paste or dictation brought: what it shows is what is sent.
 */
export function editMarkedField(stored: string, incoming: string) {
  if (hasReversingMarks(stored)) return { value: stored, removed: false };
  const value = stripReversingMarks(incoming);
  return { value, removed: value !== incoming };
}

// A mark only in the value would be chosen unread, so its code goes beside the label.
function choiceLabel({ label, value }: { label: string; value?: string }): string {
  return value && hasReversingMarks(value) && !hasReversingMarks(label)
    ? `${label} (${showReversingMarks(value)})`
    : showReversingMarks(label);
}

/** A form field as it reads. Values, the choices' included, stay as sent. */
export function readableQuestionField<
  F extends { label: string; description?: string; options?: { label: string; value?: string }[] },
>(field: F): F {
  return {
    ...field,
    label: showReversingMarks(field.label),
    description: field.description && showReversingMarks(field.description),
    ...(field.options && {
      options: field.options.map((option) => ({
        ...option,
        label: choiceLabel(option),
      })),
    }),
  };
}

/**
 * `cut`, a shortening of `full`, in at most `max` characters. A code or a surrogate pair is never
 * split, and when every mark was left out one is appended, so the reader is still warned.
 */
export function keepMarksSign(full: string, cut: string, max: number): string {
  const whole = (end: number) => cutWholeMarks(cut, end).replace(/[\uD800-\uDBFF]$/, "");
  const mark = full.match(REVERSING)?.[0];
  const head = whole(max);
  if (!mark || hasReversingMarks(head)) return head;
  // The closing mark keeps the sign from reversing anything itself.
  return `${whole(max - 2)}${mark}\u202C`;
}

/** Whether a text holds a code the server drew for a mark. */
export function hasDrawnCode(text: string): boolean {
  return DRAWN.test(text);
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
    [text, detail].some((part) => typeof part === "string" && hasDrawnCode(part))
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

const FIELD_WORDS = {
  en: {
    unlock: "Remove the marks and edit",
    restore: "Undo the edit",
    removed: "An invisible character that reverses text was removed.",
  },
  it: {
    unlock: "Togli i segni e modifica",
    restore: "Annulla la modifica",
    removed: "Ho tolto un segno invisibile che rovescia il testo.",
  },
};

/** What a field holding marks offers and says. */
export function markedFieldWords(locale: string) {
  return locale.toLowerCase().startsWith("it") ? FIELD_WORDS.it : FIELD_WORDS.en;
}
