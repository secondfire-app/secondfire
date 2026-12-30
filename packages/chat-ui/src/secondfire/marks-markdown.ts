import type { MessageBlock } from "@secondfire/contracts";
import { askDetailIsMarkdown, askHasReversingMarks, readableAsk } from "@secondfire/core";
import { replaceMarkReferences } from "@secondfire/core/mark-references";

/**
 * Draws the marks that Markdown would only produce while rendering, written as `&#x202e;`. Marks
 * present as characters are `showReversingMarks`' work. Link addresses stay as written, so a link
 * goes where it did. For display only.
 */
function showMarkdownMarks(source: string): string {
  return replaceMarkReferences(source, (_, point) => `\\u{${point.toString(16)}}`, {
    destinations: false,
  });
}

/** `readableAsk` for a card that renders its title and detail as Markdown. */
export function readableMarkdownAsk<T extends MessageBlock>(stored: T): T {
  const block = readableAsk(stored);
  if (block.kind !== "ask") return block;
  const text = showMarkdownMarks(block.text);
  const detail =
    block.detail && askDetailIsMarkdown(block) ? showMarkdownMarks(block.detail) : block.detail;
  return text === block.text && detail === block.detail ? block : { ...block, text, detail };
}

/** Whether to warn on such a card: from the same content it shows. */
export function markdownAskHasMarks(stored: MessageBlock): boolean {
  if (askHasReversingMarks(stored)) return true;
  if (stored.kind !== "ask") return false;
  if (showMarkdownMarks(stored.text) !== stored.text) return true;
  return Boolean(
    stored.detail &&
      askDetailIsMarkdown(stored) &&
      showMarkdownMarks(stored.detail) !== stored.detail,
  );
}
