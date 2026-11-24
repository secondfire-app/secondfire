import { koalaCleaningEntries, koalaMemoryText } from "../koala-memory-keeper/cleaning.js";
import type { KoalaWriterEdits, KoalaWriterLine } from "./writer.js";

/**
 * Koala fork, scrittore unico della memoria: the lines the writer works on, kept inside a memory
 * document. One fact per line: `- 2026-11-24: testo (trovato dall'agente, da confermare)`. Only
 * the lines that changed are touched: headings, tables, code and what a person typed stay as
 * they are, letter for letter.
 */
const { bare, bulletOf } = koalaMemoryText;
const MARKS = /\s*\((trovato dall'agente(?:, da confermare)?|da confermare)\)\s*$/u;

/** A line of a document as the writer reads it; `at` is its place in the document. */
export type KoalaWriterDocumentLine = { at: number; line: KoalaWriterLine };

/**
 * The entries of a document: plain lines and bullets, each with the day it starts with (or, with
 * none, the day the document was last saved), its marks and the heading it is under.
 */
export function koalaWriterDocumentLines(
  content: string,
  updatedAt: string | Date,
): KoalaWriterDocumentLine[] {
  return koalaCleaningEntries(content, [], updatedAt).map((entry) => {
    const text = bare(entry.text);
    const marks = MARKS.exec(text)?.[1] ?? "";
    return {
      at: entry.line,
      line: {
        text: text.replace(MARKS, ""),
        day: entry.day,
        by: marks.startsWith("trovato") ? "agente" : "persona",
        ...(marks.endsWith("da confermare") ? { unsure: true } : {}),
        ...(entry.section ? { page: entry.section } : {}),
      },
    };
  });
}

/** A fact as one line of a document, with its day in front and its marks at the end. */
export function koalaWriterDocumentLine(line: KoalaWriterLine, bullet = "- ") {
  const marks = [
    ...(line.by === "agente" ? ["trovato dall'agente"] : []),
    ...(line.unsure ? ["da confermare"] : []),
  ];
  const text = line.text.replace(/\s+/g, " ").trim();
  return `${bullet}${line.day ? `${line.day}: ` : ""}${text}${marks.length ? ` (${marks.join(", ")})` : ""}`;
}

/**
 * The document after a pass: changed lines in their place, removed lines gone, new lines at the
 * end. `lines` are the ones `koalaWriterDocumentLines` gave for this very content.
 */
export function koalaWriterDocumentApply(
  content: string,
  lines: readonly KoalaWriterDocumentLine[],
  edits: KoalaWriterEdits,
): string {
  const rows = content.replace(/\r\n?/g, "\n").split("\n");
  const changed = new Map<number, string | null>();
  for (const at of edits.removed) {
    const place = lines[at];
    if (place) changed.set(place.at, null);
  }
  for (const { at, line } of edits.set) {
    const place = lines[at];
    if (place) changed.set(place.at, koalaWriterDocumentLine(line, bulletOf(rows[place.at] ?? "")));
  }
  const kept = rows.flatMap((row, at) => {
    if (!changed.has(at)) return [row];
    const next = changed.get(at);
    return next === null || next === undefined ? [] : [next];
  });
  const added = edits.added.map((line) => koalaWriterDocumentLine(line));
  if (!added.length) return kept.join("\n");
  // New facts follow the last line that says something, with the document's own ending kept.
  let end = kept.length;
  while (end > 0 && !kept[end - 1]!.trim()) end -= 1;
  return (
    [...kept.slice(0, end), ...added, ...kept.slice(end)].join("\n") +
    (end === kept.length ? "\n" : "")
  );
}

/**
 * What an agent reads of a document when the writer keeps it: every line, except a finding from
 * outside that no person has confirmed yet. It stays on the page with its two marks; it does not
 * stand in front of an agent that is about to act.
 */
export function koalaWriterDocumentForAgents(content: string, updatedAt: string | Date): string {
  const hidden = new Set(
    koalaWriterDocumentLines(content, updatedAt)
      .filter(({ line }) => line.by === "agente" && line.unsure)
      .map(({ at }) => at),
  );
  if (!hidden.size) return content;
  return content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((_, at) => !hidden.has(at))
    .join("\n");
}
