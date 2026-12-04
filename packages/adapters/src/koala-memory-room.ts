import { BOT_MEMORY_MAX_BYTES, MEMORY_ARCHIVE_PATH } from "@rakazo/contracts";
import { byteLength } from "@rakazo/core";
import { editMemory } from "./memory/memory-tools.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): with the memory full a save
 * failed («Memory is full (4096 bytes)») and an old_text quoted a little differently failed too
 * («No entry contains old_text»), so the agent forgot what the owner had said and asked again.
 *
 * Now a save never fails for room. Past the cap (BOT_MEMORY_MAX_BYTES, 16 KB) the fact is saved and
 * the result asks the agent to merge and shorten similar entries by itself, in the same turn,
 * without asking the person. Should the memory still grow past KOALA_MEMORY_HARD_BYTES, Koala moves
 * the oldest entries to an archive document of the same agent and chat, and the agent can read
 * them again with remember read_only.
 *
 * Memoria pulita (23/11/2026, the owner's rule: «la memoria va tenuta sempre pulita e se c'è un
 * doppione va eliminato»): the archive no longer enters the agent's instructions; the agent is
 * asked to remove duplicates and superseded entries, not only to shorten; the memory keeper, where
 * it is on, cleans a document that went past its cap; and a fact that is already saved, whatever
 * its date, quotes or case, is not saved twice.
 */
export const KOALA_MEMORY_HARD_BYTES = BOT_MEMORY_MAX_BYTES + 4 * 1024;
export const KOALA_MEMORY_ARCHIVE_PATH = MEMORY_ARCHIVE_PATH;

export const KOALA_MEMORY_CONSOLIDATE = `Salvato. La memoria ha superato ${BOT_MEMORY_MAX_BYTES / 1024} KB: adesso, in questo turno e da solo, togli i doppioni e le voci superate da un valore più recente, e accorcia le altre, con remember e old_text (copiato da entries): un fatto per riga, con la data. Non togliere decisioni o fatti ancora validi. Non chiedere niente alla persona per questo.`;

export type KoalaMemoryEdit =
  | {
      content: string;
      alreadySaved?: string[];
      consolidate?: string;
      entries?: string[];
      /** Entries left out of `entries`: the memory itself is in the agent's context. */
      entriesOmitted?: number;
      archive?: { path: string; added: string };
    }
  | { error: string; entries: string[] };

/**
 * The same entry with other spaces, quotes, case, Johnny's note or the date in front is still the
 * same entry.
 */
function comparable(text: string) {
  return text
    .normalize("NFKC")
    .replace(/\(insegnato da Johnny il [^)]*\)/giu, "")
    .replace(/[«»“”„"'‘’`*_]/gu, "")
    .replace(/^\s*[-•]\s*/u, "")
    .replace(/^\s*(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})\s*[:—–-]?\s*/u, "")
    .replace(/[\s.]+$/u, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}

/** A new one-line fact that an entry already states, apart from date, quotes, case and spaces. */
function alreadySaved(existing: string, fact: string) {
  const next = fact.trim();
  if (!next || next.includes("\n")) return false;
  const target = comparable(next);
  return Boolean(target) && linesOf(existing).some((line) => comparable(line) === target);
}

function linesOf(content: string) {
  return content.replace(/\r\n/g, "\n").split("\n");
}

/** One line whose comparable form holds the comparable old_text, when exactly one does. */
function looseEdit(existing: string, fact: string, oldText: string): string | undefined {
  const target = comparable(oldText);
  if (!target || oldText.includes("\n")) return undefined;
  const lines = linesOf(existing);
  const matches = lines.flatMap((line, index) =>
    line.trim() && comparable(line).includes(target) ? [index] : [],
  );
  if (matches.length !== 1) return undefined;
  const next = fact.trim().replace(/\r\n/g, "\n");
  const index = matches[0]!;
  const kept = next
    ? [...lines.slice(0, index), next, ...lines.slice(index + 1)]
    : [...lines.slice(0, index), ...lines.slice(index + 1)];
  return kept.join("\n");
}

function entriesOf(content: string) {
  return linesOf(content).filter((line) => line.trim());
}

// A tool result past about 12 KB is cut, the merge request too; the oldest entries are the ones to
// merge first, and the whole memory is in the agent's context anyway.
const ENTRIES_BYTES = 3_000;
function someEntries(content: string) {
  const all = entriesOf(content);
  const kept: string[] = [];
  let bytes = 0;
  for (const entry of all) {
    bytes += byteLength(entry) + 4;
    if (bytes > ENTRIES_BYTES) break;
    kept.push(entry);
  }
  return kept.length < all.length
    ? { entries: kept, entriesOmitted: all.length - kept.length }
    : { entries: kept };
}

/** Oldest entries (the first lines after a title) go to the archive until the cap holds. */
function archiveOldest(content: string, keep: string) {
  const lines = linesOf(content);
  const titled = lines[0]?.startsWith("#") ? 1 : 0;
  const moved: string[] = [];
  let rest = lines;
  while (byteLength(rest.join("\n")) > BOT_MEMORY_MAX_BYTES) {
    const at = rest.findIndex((line, index) => index >= titled && line.trim() && line !== keep);
    if (at === -1) break;
    moved.push(rest[at]!);
    rest = [...rest.slice(0, at), ...rest.slice(at + 1)];
  }
  return { content: rest.join("\n"), added: moved.length ? `${moved.join("\n")}\n` : "" };
}

/** A remember edit that never fails for room and forgives small quoting differences. */
export function koalaMemoryEdit(existing: string, fact: string, oldText = ""): KoalaMemoryEdit {
  // Memoria pulita: the same fact is never saved a second time.
  if (!oldText.trim() && alreadySaved(existing, fact))
    return { content: existing, alreadySaved: [fact.trim()] };
  const strict = editMemory(existing, fact, oldText, Number.POSITIVE_INFINITY);
  let content: string;
  if ("error" in strict) {
    const loose = looseEdit(existing, fact, oldText);
    if (loose === undefined) return strict;
    content = loose;
  } else content = strict.content;
  const bytes = byteLength(content);
  if (bytes <= BOT_MEMORY_MAX_BYTES || bytes <= byteLength(existing)) return { content };
  if (bytes <= KOALA_MEMORY_HARD_BYTES)
    return { content, consolidate: KOALA_MEMORY_CONSOLIDATE, ...someEntries(content) };
  const newest = fact.trim().split("\n").at(-1) ?? "";
  const archived = archiveOldest(content, newest);
  return {
    content: archived.content,
    consolidate: KOALA_MEMORY_CONSOLIDATE,
    ...someEntries(archived.content),
    archive: { path: KOALA_MEMORY_ARCHIVE_PATH, added: archived.added },
  };
}
