import type { MessageBlock } from "@secondfire/contracts";
import { askDetailIsMarkdown, askHasReversingMarks, readableAsk } from "@secondfire/core";
import remarkParse from "remark-parse";
import { unified } from "unified";

// Numeric character references. None of the nine marks has a named one.
const REFERENCE = /&#(?:[xX]([0-9a-fA-F]{1,6})|(\d{1,7}));/g;

type Node = {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: Node[];
};

/** Where Markdown shows the source as written, so a reference stays a reference. */
function codeRanges(node: Node, ranges: [number, number][] = []) {
  if (node.type === "code" || node.type === "inlineCode") {
    const { start, end } = node.position ?? {};
    if (start?.offset !== undefined && end?.offset !== undefined)
      ranges.push([start.offset, end.offset]);
  }
  for (const child of node.children ?? []) codeRanges(child, ranges);
  return ranges;
}

/**
 * Draws the marks that Markdown would only produce while rendering, written as `&#x202e;`. Marks
 * present as characters are `showReversingMarks`' work. For display only.
 */
function showMarkdownMarks(source: string): string {
  if (!source.includes("&#")) return source;
  const code = codeRanges(unified().use(remarkParse).parse(source) as Node);
  return source.replace(REFERENCE, (reference, hex, decimal, at: number) => {
    const point = Number.parseInt(hex ?? decimal, hex ? 16 : 10);
    const reverses = (point >= 0x202a && point <= 0x202e) || (point >= 0x2066 && point <= 0x2069);
    let slashes = 0;
    while (source[at - 1 - slashes] === "\\") slashes++;
    if (!reverses || slashes % 2 || code.some(([start, end]) => at >= start && at < end))
      return reference;
    return `\\u{${point.toString(16)}}`;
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
