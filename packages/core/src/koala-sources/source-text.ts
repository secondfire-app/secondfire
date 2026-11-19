import { docxParagraphs } from "./docx-text.js";
import { pdfPages } from "./pdf-text.js";
import {
  KOALA_DOCX_MIME_TYPE,
  KOALA_PDF_MIME_TYPE,
  KOALA_SOURCE_LIMITS,
  KoalaSourceTextError,
} from "./source-limits.js";

export * from "./source-limits.js";

/**
 * Koala fork, memoria fase 2 blocco B: the citable passages of a source document.
 * Pure and dependency-free beyond fflate (already in the lockfile), so the same reader runs in
 * the API, the worker and tests. Unknown formats are kept as sources without passages.
 */
export type KoalaSourcePassageText = {
  /** 1-based position in the version; with the version, the passage's stable address. */
  ordinal: number;
  /** Where a person finds it: «pagina 2, passaggio 3» or «paragrafo 4». */
  locator: string;
  text: string;
};
export type KoalaSourceText =
  | { status: "done"; format: "pdf" | "docx" | "text"; passages: KoalaSourcePassageText[] }
  | { status: "unsupported"; passages: [] };

export function koalaSourceFormat(mimeType: string, fileName = ""): "pdf" | "docx" | "text" | null {
  const type = mimeType.split(";")[0]!.trim().toLowerCase();
  const name = fileName.toLowerCase();
  if (type === KOALA_PDF_MIME_TYPE || name.endsWith(".pdf")) return "pdf";
  if (type === KOALA_DOCX_MIME_TYPE || name.endsWith(".docx")) return "docx";
  if (type.startsWith("text/") || /\.(txt|md|markdown|csv)$/.test(name)) return "text";
  return null;
}

const normalize = (value: string) =>
  value
    .replace(/\r\n?/g, "\n")
    .replace(/[\t  ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();

/** Splits text longer than one passage at word boundaries, so no passage is ever cut silently. */
function pieces(text: string): string[] {
  const max = KOALA_SOURCE_LIMITS.passageChars;
  if (text.length <= max) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const cut = rest.lastIndexOf(" ", max);
    const at = cut > max / 2 ? cut : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

function collect(
  groups: Array<{ prefix: string; paragraphs: string[] }>,
): KoalaSourcePassageText[] {
  const passages: KoalaSourcePassageText[] = [];
  for (const group of groups) {
    let index = 0;
    for (const paragraph of group.paragraphs) {
      const text = normalize(paragraph).replace(/\n/g, " ");
      if (!text) continue;
      index++;
      const parts = pieces(text);
      parts.forEach((part, partIndex) => {
        if (passages.length >= KOALA_SOURCE_LIMITS.passages)
          throw new KoalaSourceTextError("too_large");
        passages.push({
          ordinal: passages.length + 1,
          locator: `${group.prefix}${index}${parts.length > 1 ? `.${partIndex + 1}` : ""}`,
          text: part,
        });
      });
    }
  }
  return passages;
}

/** Paragraphs of a page: a blank line ends one, and so does a line ending a sentence. */
function pageParagraphs(page: string): string[] {
  const out: string[] = [];
  let current: string[] = [];
  for (const raw of normalize(page).split("\n")) {
    const line = raw.trim();
    if (!line) {
      if (current.length) out.push(current.join(" "));
      current = [];
      continue;
    }
    current.push(line);
    if (/[.;:!?»")]$/.test(line)) {
      out.push(current.join(" "));
      current = [];
    }
  }
  if (current.length) out.push(current.join(" "));
  return out;
}

export function koalaSourceText(
  bytes: Uint8Array,
  mimeType: string,
  fileName = "",
): KoalaSourceText {
  const format = koalaSourceFormat(mimeType, fileName);
  if (format === "pdf") {
    const pages = pdfPages(bytes);
    return {
      status: "done",
      format,
      passages: collect(
        pages.map((page, index) => ({
          prefix: `pagina ${index + 1}, passaggio `,
          paragraphs: pageParagraphs(page),
        })),
      ),
    };
  }
  if (format === "docx")
    return {
      status: "done",
      format,
      passages: collect([{ prefix: "paragrafo ", paragraphs: docxParagraphs(bytes) }]),
    };
  if (format === "text") {
    if (bytes.byteLength > KOALA_SOURCE_LIMITS.inflatedBytes)
      throw new KoalaSourceTextError("too_large");
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    return {
      status: "done",
      format,
      passages: collect([{ prefix: "paragrafo ", paragraphs: normalize(text).split(/\n{2,}/) }]),
    };
  }
  return { status: "unsupported", passages: [] };
}
