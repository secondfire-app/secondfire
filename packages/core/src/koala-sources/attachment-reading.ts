import { isAttachmentImageMimeType } from "@rakazo/contracts";
import { koalaKeywordScores } from "../koala-search/keyword.js";
import { docxParagraphs } from "./docx-text.js";
import { pdfPages, pdfWithPages } from "./pdf-text.js";
import { KoalaSourceTextError } from "./source-limits.js";
import { koalaSourceFormat, koalaSourceText } from "./source-text.js";

/**
 * Koala fork, 20/11/2026: reading a chat attachment without a computer (read_attachment and
 * search_attachment). A short PDF goes whole to a model that reads PDFs; a long one never enters
 * the context whole: the agent searches it (passages as the sources of a practice have them,
 * scored like the practice memory's word search) and reads the pages it needs. Scanned pages it
 * asks for go to a model that reads PDFs as a PDF of only those pages. Every limit is here, so
 * the tools, the prompt and the report say the same numbers.
 */
export const KOALA_ATTACHMENT_READING = {
  /** A PDF up to this many pages goes whole to a model that reads PDFs. */
  documentMaxPages: 30,
  /** PDF pages the server reads or searches. Later pages are never read. */
  maxPages: 300,
  /** PDF pages in one read, as text or as a PDF of those pages. */
  pagesPerRead: 10,
  /** Characters of document text in one result, below the 12,000 a tool result keeps. */
  charsPerRead: 10_000,
  /** Parts of a Word or text file above which the agent is told to search it instead. */
  wholeTextParts: 3,
  /** Passages one search returns at most, and by default. */
  searchResults: 12,
  defaultSearchResults: 6,
} as const;

export type KoalaAttachmentKind = "pdf" | "docx" | "text" | "image" | "other";

export function koalaAttachmentKind(mimeType: string, name = ""): KoalaAttachmentKind {
  if (isAttachmentImageMimeType(mimeType)) return "image";
  return koalaSourceFormat(mimeType, name) ?? "other";
}

export type KoalaAttachmentReadingInput = {
  bytes: Uint8Array;
  mimeType: string;
  name: string;
  /** PDF only: the pages to read, 1-based; to_page defaults to a full read from from_page. */
  fromPage?: number;
  toPage?: number;
  /** Word and text only: the part to read, 1-based. */
  part?: number;
  /** The run's model reads PDFs given as documents. */
  readsPdf: boolean;
  /** The run's model sees images. */
  seesImages: boolean;
  /** Read the text even when the model reads PDFs (after a document could not be sent). */
  asText?: boolean;
};

/**
 * What read_attachment returns. `document`: the caller attaches `pdf` (the whole file, or a PDF
 * of only the requested pages) after `text`; `image`: the caller attaches the picture.
 */
export type KoalaAttachmentReading =
  | { route: "document"; text: string; pages: number[]; pdf: Uint8Array }
  | { route: "image"; text: string }
  | { route: "text"; text: string; scanned: boolean }
  | { route: "none"; text: string };

const label = (name: string) => JSON.stringify(name);
const limits = KOALA_ATTACHMENT_READING;

/** Pieces of at most `max` characters, cut at a line or word boundary when there is one. */
export function koalaTextPieces(text: string, max: number = limits.charsPerRead) {
  const pieces: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const line = rest.lastIndexOf("\n", max);
    const space = rest.lastIndexOf(" ", max);
    const cut = line > max / 2 ? line : space > max / 2 ? space : max;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) pieces.push(rest);
  return pieces;
}

/** «3-5, 9» for pages 3, 4, 5 and 9. */
export function koalaPageRanges(pages: readonly number[]): string {
  const ranges: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j]! + 1) j++;
    ranges.push(i === j ? `${pages[i]}` : `${pages[i]}-${pages[j]}`);
    i = j;
  }
  return ranges.join(", ");
}

const wholeNumber = (value: number | undefined) =>
  Number.isInteger(value) && (value as number) >= 1 ? (value as number) : undefined;

function failure(name: string, error: unknown): KoalaAttachmentReading {
  if (error instanceof KoalaSourceTextError && error.reason === "too_large")
    return {
      route: "none",
      text: `Attachment ${label(name)} is too large to read without a computer. Tell the person in one sentence and ask for a shorter file or the pages that matter.`,
    };
  return {
    route: "none",
    text: `Attachment ${label(name)} could not be read: the file is damaged or in a form the server cannot open. Tell the person in one sentence; do not guess its contents.`,
  };
}

const emptyPages = (pages: readonly string[], upTo = pages.length) =>
  pages.slice(0, upTo).flatMap((text, index) => (text.trim() ? [] : [index + 1]));

/** A long PDF: what it holds and how to reach it, never its whole text. */
function pdfOverview(input: KoalaAttachmentReadingInput, pages: string[]): KoalaAttachmentReading {
  const name = label(input.name);
  const total = pages.length;
  const readable = Math.min(total, limits.maxPages);
  const empty = emptyPages(pages, readable);
  if (empty.length === readable)
    return {
      route: "text",
      scanned: true,
      text: `Attachment ${name} (PDF, ${total} pages) has no readable text: it is probably a scanned document, too long to read whole. ${
        input.readsPdf
          ? `Ask the person which pages matter, then read them with from_page and to_page (up to ${limits.pagesPerRead} at a time): they come to you as a PDF of those pages.`
          : "This model cannot read scanned pages. Ask the person for a PDF with text, or for the content written in the chat."
      } Do not guess its contents.`,
    };
  return {
    route: "text",
    scanned: false,
    text: [
      `Attachment ${name} (PDF, ${total} pages) is too long to read whole (more than ${limits.documentMaxPages} pages).`,
      `Find what you need with search_attachment (file ${name} and a few words); each passage comes with its page. Then read whole pages with read_attachment, from_page and to_page, up to ${limits.pagesPerRead} at a time.`,
      total > limits.maxPages
        ? `Only the first ${limits.maxPages} pages can be searched or read without a computer.`
        : "",
      empty.length
        ? `Pages without readable text (probably scanned), which search cannot find: ${koalaPageRanges(empty)}. ${
            input.readsPdf
              ? "Read them by page: they come to you as a PDF of those pages."
              : "This model cannot read them; say so if they matter."
          }`
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

/** Pages from..to as text; the scanned ones, for a model that reads PDFs, as a PDF of them. */
function pdfRange(
  input: KoalaAttachmentReadingInput,
  pages: string[],
  from: number,
): KoalaAttachmentReading {
  const name = label(input.name);
  const total = pages.length;
  const readable = Math.min(total, limits.maxPages);
  if (from > readable)
    return {
      route: "none",
      text:
        total > limits.maxPages
          ? `Attachment ${name} has ${total} pages; only the first ${limits.maxPages} can be read without a computer. Page ${from} is beyond them.`
          : `Attachment ${name} has ${total} pages; there is no page ${from}.`,
    };
  const asked = wholeNumber(input.toPage);
  const to = Math.min(readable, from + limits.pagesPerRead - 1, asked ?? Number.POSITIVE_INFINITY);
  if (to < from) return { route: "none", text: `to_page must not be before from_page (${from}).` };
  const range = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const scanned = range.filter((page) => !pages[page - 1]!.trim());
  if (scanned.length && input.readsPdf && !input.asText) {
    const pdf = pdfWithPages(input.bytes, range);
    if (pdf)
      return {
        route: "document",
        pages: range,
        pdf,
        text: `Attachment ${name} (PDF, ${total} pages): pages ${from}-${to} follow as a PDF of only those pages, scanned ones included (${koalaPageRanges(scanned)}). Read them there.`,
      };
  }
  const shown: string[] = [];
  let used = 0;
  let page = from;
  while (page <= to) {
    const body = pages[page - 1]!.trim();
    const block = `--- Page ${page} ---\n${body || "(no readable text on this page: it may be a scanned image)"}`;
    // Always at least one page; a page longer than the budget is cut and says so.
    if (shown.length && used + block.length > limits.charsPerRead) break;
    const kept =
      block.length > limits.charsPerRead
        ? `${block.slice(0, limits.charsPerRead)}\n(page ${page} continues: it is longer than one read)`
        : block;
    shown.push(kept);
    used += kept.length;
    page++;
  }
  const lastShown = page - 1;
  const missing = scanned.filter((p) => p <= lastShown);
  const header = `Attachment ${name} (PDF, ${total} pages). Text read by the server, pages ${from}-${lastShown} of ${total}.${
    missing.length
      ? ` Pages ${koalaPageRanges(missing)} have no readable text${input.readsPdf ? "" : " and this model cannot read scanned pages"}; if they matter, say so.`
      : ""
  }`;
  const next =
    lastShown < readable
      ? `[More pages: call read_attachment with file ${name} and from_page ${lastShown + 1}.]`
      : total > limits.maxPages
        ? `[Pages after ${limits.maxPages} cannot be read without a computer. Tell the person if they matter.]`
        : "[End of document.]";
  return {
    route: "text",
    scanned: !!missing.length,
    text: [header, ...shown, next].join("\n\n"),
  };
}

function readPdf(input: KoalaAttachmentReadingInput): KoalaAttachmentReading {
  const name = label(input.name);
  const pages = pdfPages(input.bytes);
  if (!pages.length)
    return {
      route: "none",
      text: `Attachment ${name} is a PDF whose pages the server cannot find. Tell the person in one sentence; do not guess its contents.`,
    };
  const from = wholeNumber(input.fromPage);
  const short = pages.length <= limits.documentMaxPages;
  if (from === undefined && short && input.readsPdf && !input.asText)
    return {
      route: "document",
      pages: pages.map((_, i) => i + 1),
      pdf: input.bytes,
      text: `Attachment ${name} (PDF, ${pages.length} pages) follows whole as a document: read it there, scanned pages included. If it did not arrive, call read_attachment again with as_text true.`,
    };
  if (from === undefined && !short) return pdfOverview(input, pages);
  if (from === undefined && emptyPages(pages).length === pages.length)
    return {
      route: "text",
      scanned: true,
      text: `Attachment ${name} (PDF, ${pages.length} pages) has no readable text: it is probably a scanned document, and this model cannot read it as a document. Ask the person for a PDF with text, or for the content written in the chat. Say this in one sentence and do not guess its contents.`,
    };
  return pdfRange(input, pages, from ?? 1);
}

function piecesText(
  input: KoalaAttachmentReadingInput,
  kind: "Word document" | "text file",
  text: string,
): KoalaAttachmentReading {
  const name = label(input.name);
  const pieces = koalaTextPieces(text);
  if (!pieces.length)
    return { route: "text", scanned: false, text: `Attachment ${name} (${kind}) is empty.` };
  const part = wholeNumber(input.part) ?? 1;
  if (part > pieces.length)
    return {
      route: "none",
      text: `Attachment ${name} has ${pieces.length} parts; there is no part ${part}.`,
    };
  const long = pieces.length > limits.wholeTextParts;
  const next =
    part < pieces.length
      ? `[More: call read_attachment with file ${name} and part ${part + 1}.${long ? ` It is long: to find something, call search_attachment with file ${name} and a few words.` : ""}]`
      : "[End of document.]";
  return {
    route: "text",
    scanned: false,
    text: [
      `Attachment ${name} (${kind}), part ${part} of ${pieces.length}.`,
      pieces[part - 1]!,
      next,
    ].join("\n\n"),
  };
}

/** Reads one attachment's bytes for the agent. Pure: no database, no model, no computer. */
export function koalaReadAttachment(input: KoalaAttachmentReadingInput): KoalaAttachmentReading {
  const name = label(input.name);
  const kind = koalaAttachmentKind(input.mimeType, input.name);
  try {
    if (kind === "image")
      return input.seesImages
        ? { route: "image", text: `Attachment ${name} is the image below.` }
        : {
            route: "none",
            text: `Attachment ${name} is an image, and this model cannot see images. Tell the person in one sentence.`,
          };
    if (kind === "pdf") return readPdf(input);
    if (kind === "docx")
      return piecesText(input, "Word document", docxParagraphs(input.bytes).join("\n"));
    if (kind === "text")
      return piecesText(
        input,
        "text file",
        new TextDecoder("utf-8", { fatal: false }).decode(input.bytes),
      );
  } catch (error) {
    return failure(input.name, error);
  }
  return {
    route: "none",
    text: `Attachment ${name} (${input.mimeType}) cannot be read without a computer: only PDF, Word .docx, text, CSV and images can. Tell the person in one sentence.`,
  };
}

/**
 * search_attachment: the passages of a PDF, Word or text attachment that answer some words.
 * Passages are those of a practice's source (koalaSourceText: «pagina 4, passaggio 2»,
 * «paragrafo 7»); they are scored with the practice memory's word search (Italian roots, BM25).
 * Computed from the file each time: no copy of the text is kept anywhere.
 */
export function koalaSearchAttachment(input: {
  bytes: Uint8Array;
  mimeType: string;
  name: string;
  query: string;
  limit?: number;
}): { text: string; found: number } {
  const name = label(input.name);
  const kind = koalaAttachmentKind(input.mimeType, input.name);
  if (kind !== "pdf" && kind !== "docx" && kind !== "text")
    return {
      found: 0,
      text: `Attachment ${name} cannot be searched: only PDF, Word .docx, text and CSV can.`,
    };
  let passages: ReturnType<typeof koalaSourceText>["passages"];
  let empty: number[] = [];
  let total = 0;
  try {
    passages = koalaSourceText(input.bytes, input.mimeType, input.name).passages;
    if (kind === "pdf") {
      const pages = pdfPages(input.bytes);
      total = pages.length;
      empty = emptyPages(pages, Math.min(total, limits.maxPages));
    }
  } catch (error) {
    return { found: 0, text: failure(input.name, error).text };
  }
  const page = (locator: string) => Number(locator.match(/^pagina (\d+),/)?.[1] ?? 0);
  const searchable = passages.filter((p) => kind !== "pdf" || page(p.locator) <= limits.maxPages);
  const limit = Math.min(
    limits.searchResults,
    wholeNumber(input.limit) ?? limits.defaultSearchResults,
  );
  const scores = koalaKeywordScores(
    input.query,
    searchable.map((p) => ({ id: String(p.ordinal), text: p.text })),
  ).slice(0, limit);
  const byOrdinal = new Map(searchable.map((p) => [String(p.ordinal), p]));
  const scanned = empty.length
    ? `Pages without readable text, which search cannot find: ${koalaPageRanges(empty)}.`
    : "";
  if (!scores.length)
    return {
      found: 0,
      text: [
        `No passage of attachment ${name} matches ${JSON.stringify(input.query)}. Try other words, or fewer.`,
        scanned,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  const budget = Math.floor(limits.charsPerRead / scores.length);
  const lines = scores.map(({ id }) => {
    const passage = byOrdinal.get(id)!;
    const body = passage.text.length > budget ? `${passage.text.slice(0, budget)}…` : passage.text;
    return `[${passage.locator}] ${body}`;
  });
  return {
    found: scores.length,
    text: [
      `Attachment ${name}${kind === "pdf" ? ` (PDF, ${total} pages)` : ""}: ${scores.length} passage${scores.length === 1 ? "" : "s"} for ${JSON.stringify(input.query)}, best first. Cite the page or paragraph.`,
      ...lines,
      kind === "pdf"
        ? `To read a whole page, call read_attachment with file ${name}, from_page and to_page.`
        : "",
      scanned,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}
