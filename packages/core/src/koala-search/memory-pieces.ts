/**
 * Koala fork, memoria: ricerca unica (23/11/2026). What text stands for a place when it is
 * indexed, as the measure of part 2 chose it (docs/koala/memoria/2026-11-23-misura-parte-2-rapporto.md):
 *
 * - a chat message is searched by meaning as it is, and by words together with the message
 *   before and the one after;
 * - a sheet is cut at paragraphs and headings, under a word limit, for both;
 * - an agent's notes are one place per line;
 * - a practice's facts, passages and episodes are one place each.
 *
 * A place is what a search returns (a message, a sheet, a line, a fact). A piece is a part of
 * its text: long texts have several, and the best piece speaks for the place.
 */
export const KOALA_MEMORY_DEPOSITS = ["chat", "foglio", "appunti", "pratica"] as const;
export type KoalaMemoryDeposit = (typeof KOALA_MEMORY_DEPOSITS)[number];

/** Words in a piece, at most. */
export const KOALA_MEMORY_PIECE_WORDS = 90;

const words = (value: string) => value.split(/\s+/).filter(Boolean).length;

/**
 * Cuts a text into pieces of at most `limit` words, at blank lines and headings first, then
 * at sentences. A heading stays with the paragraph under it. A short text is its only piece.
 */
export function koalaMemoryPieces(text: string, limit = KOALA_MEMORY_PIECE_WORDS): string[] {
  if (words(text) <= limit) return [text];
  const paragraphs = text
    .split(/\n\s*\n|\n(?=#{1,6}\s)/)
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) =>
      words(part) <= limit ? [part] : (part.match(/[^.!?\n]+[.!?]*\n?/g) ?? [part]),
    );
  const pieces: string[] = [];
  let current = "";
  for (const part of paragraphs) {
    const heading = /^#{1,6}\s/.test(current) && !current.includes("\n");
    if (current && !heading && words(current) + words(part) > limit) {
      pieces.push(current);
      current = part;
    } else current = current ? `${current}\n${part}` : part;
  }
  if (current) pieces.push(current);
  return pieces;
}

/** The lines of an agent's notes that say something: one place each, numbered from 1. */
export function koalaMemoryNoteLines(content: string): Array<{ line: number; text: string }> {
  return content.split("\n").flatMap((raw, index) => {
    const text = raw.replace(/^\s*[-*]\s+/, "").trim();
    // Headings, rules and empty lines carry nothing to find.
    if (!text || /^#{1,6}\s/.test(text) || /^[-=*_\s]+$/.test(text)) return [];
    return [{ line: index + 1, text }];
  });
}

/**
 * The fingerprint model reads «query: » in front of a question and «passage: » in front of a
 * text (the model card of multilingual-e5). Without them the quality drops and nothing fails,
 * so no caller writes the prefix by hand: these two functions are the only way to a model.
 */
export const KOALA_FINGERPRINT_QUERY_PREFIX = "query: ";
export const KOALA_FINGERPRINT_PASSAGE_PREFIX = "passage: ";
/** Characters of a text sent to the model, at most: the model reads about 512 tokens. */
export const KOALA_FINGERPRINT_TEXT_LIMIT = 2_000;

export const koalaFingerprintQuestion = (question: string) =>
  `${KOALA_FINGERPRINT_QUERY_PREFIX}${question.slice(0, KOALA_FINGERPRINT_TEXT_LIMIT)}`;
export const koalaFingerprintPassage = (text: string) =>
  `${KOALA_FINGERPRINT_PASSAGE_PREFIX}${text.slice(0, KOALA_FINGERPRINT_TEXT_LIMIT)}`;

/** Whether every text goes to the model as a question or as a passage: the check a model runs. */
export function koalaFingerprintInputsPrefixed(texts: readonly string[]): boolean {
  return texts.every(
    (text) =>
      text.startsWith(KOALA_FINGERPRINT_QUERY_PREFIX) ||
      text.startsWith(KOALA_FINGERPRINT_PASSAGE_PREFIX),
  );
}

/** A fingerprint as it is stored: 32-bit floats, base64. 768 numbers are about 4 KB. */
export function koalaEncodeFingerprint(vector: readonly number[]): string {
  const floats = Float32Array.from(vector);
  const bytes = new Uint8Array(floats.buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

export function koalaDecodeFingerprint(stored: string): Float32Array {
  const binary = atob(stored);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  if (bytes.length % 4) throw new Error("Koala fingerprint: wrong length");
  return new Float32Array(bytes.buffer);
}
