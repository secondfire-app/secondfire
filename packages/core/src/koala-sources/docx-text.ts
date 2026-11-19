import { strFromU8, unzipSync } from "fflate";
import { KOALA_SOURCE_LIMITS, KoalaSourceTextError } from "./source-limits.js";

const DOCUMENT = "word/document.xml";
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

export function decodeXmlText(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
    if (name[0] === "#") {
      const code =
        name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return ENTITIES[name.toLowerCase()] ?? match;
  });
}

/**
 * The paragraphs of a Word `.docx`, in reading order: the text of `w:t` runs, tabs and breaks.
 * Only the main document part is inflated; a part larger than the limit is refused.
 */
export function docxParagraphs(bytes: Uint8Array): string[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (file.name !== DOCUMENT) return false;
        if (
          file.originalSize > KOALA_SOURCE_LIMITS.inflatedBytes ||
          file.originalSize > Math.max(1, file.size) * KOALA_SOURCE_LIMITS.ratio
        )
          throw new KoalaSourceTextError("too_large");
        return true;
      },
    });
  } catch (error) {
    if (error instanceof KoalaSourceTextError) throw error;
    throw new KoalaSourceTextError("unreadable");
  }
  const part = files[DOCUMENT];
  if (!part) throw new KoalaSourceTextError("unreadable");
  const xml = strFromU8(part);
  const paragraphs: string[] = [];
  for (const match of xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) {
    const body = match[1]!
      .replace(/<w:tab\s*\/>/g, "<w:t>\t</w:t>")
      .replace(/<w:(?:br|cr)(?:\s[^>]*)?\/>/g, "<w:t>\n</w:t>");
    const text = [...body.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
      .map((run) => decodeXmlText(run[1]!))
      .join("");
    paragraphs.push(text);
  }
  return paragraphs;
}
