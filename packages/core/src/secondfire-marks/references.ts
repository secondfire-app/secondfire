import remarkParse from "remark-parse";
import { unified } from "unified";
import { chatGfm } from "../user-markdown/chat-gfm.js";

const parser = unified().use(remarkParse).use(chatGfm);

// Numeric character references. None of the nine marks has a named one.
const REFERENCE = /&#(?:[xX]([0-9a-fA-F]{1,6})|(\d{1,7}));/g;

type Node = {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: Node[];
};

/** Where a reference is not decoded, or, without `destinations`, only forms an address. */
function skippedRanges(
  source: string,
  node: Node,
  destinations: boolean,
  ranges: [number, number][] = [],
) {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start !== undefined && end !== undefined) {
    const written = source.slice(start, end);
    const linked = node.type === "link" || node.type === "image";
    if (
      node.type === "code" ||
      node.type === "inlineCode" ||
      node.type === "html" ||
      // An autolink or a bare address is taken as written.
      (node.type === "link" && !written.startsWith("[")) ||
      (!destinations && node.type === "definition")
    )
      ranges.push([start, end]);
    else if (!destinations && linked && written.lastIndexOf("](") >= 0)
      ranges.push([start + written.lastIndexOf("]("), end]);
  }
  for (const child of node.children ?? []) skippedRanges(source, child, destinations, ranges);
  return ranges;
}

/**
 * Rewrites the numeric references that Markdown would turn into one of the nine marks that reverse
 * text. `destinations` includes those inside link addresses, which a reader of the text never sees.
 */
export function replaceMarkReferences(
  source: string,
  replace: (reference: string, point: number) => string,
  { destinations }: { destinations: boolean },
): string {
  if (!source.includes("&#")) return source;
  const skipped = skippedRanges(source, parser.parse(source) as Node, destinations);
  return source.replace(REFERENCE, (reference, hex, decimal, at: number) => {
    const point = Number.parseInt(hex ?? decimal, hex ? 16 : 10);
    const reverses = (point >= 0x202a && point <= 0x202e) || (point >= 0x2066 && point <= 0x2069);
    let slashes = 0;
    while (source[at - 1 - slashes] === "\\") slashes++;
    if (!reverses || slashes % 2 || skipped.some(([start, end]) => at >= start && at < end))
      return reference;
    return replace(reference, point);
  });
}
