const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** The words of a sentence without case or punctuation, in scripts without spaces too. */
export function spokenWords(text: string): string[] {
  return [...segmenter.segment(text.normalize("NFKC").toLowerCase())].flatMap((part) =>
    part.isWordLike ? [part.segment] : [],
  );
}

/** Whether the words are exactly that line. */
export function saysLine(words: string[], line: string): boolean {
  const expected = spokenWords(line);
  return words.length === expected.length && words.every((word, i) => word === expected[i]);
}

const CLARIFYING_WORDS_MAX = 8;
const ENDS_ASKING = /[?？؟]\s*$/u;
const PAUSES = /[,.!:…،。、，！：]/u;

/**
 * One short plain question, such as “What do you mean?”. A statement with a question attached
 * (“there is nothing, right?”) has a pause in it and does not count.
 */
export function onlyAsks(text: string): boolean {
  const asked = text.trim().replace(/^[¿¡]+/u, "");
  const words = spokenWords(asked).length;
  return (
    ENDS_ASKING.test(asked) && !PAUSES.test(asked) && words > 0 && words <= CLARIFYING_WORDS_MAX
  );
}

/** Whether a spoken line is mostly made of the words it was given to read. */
export function reads(text: string, given: string[]): boolean {
  const known = new Set(given);
  const words = spokenWords(text);
  return words.length > 0 && words.filter((word) => known.has(word)).length / words.length >= 0.75;
}

/** What is left to read after this line. Reading goes in order. */
export function leftToRead(text: string, given: string[]): string[] {
  let next = 0;
  for (const word of spokenWords(text)) next = given.indexOf(word, next) + 1 || next;
  return given.slice(next);
}

/** Recognition can drop or change a word of the line so far, and end it in the middle of one. */
const CONTINUES_MIN = 0.75;
const WORDS_MOVED_MAX = 2;

/** Whether `words` are the line that began with `start`, now with as many words or more. */
export function continuesLine(words: string[], start: string[]): boolean {
  if (!start.length || words.length < start.length) return false;
  let next = 0;
  let kept = 0;
  for (const [i, word] of start.entries()) {
    const same = (other: string) =>
      other === word || (i === start.length - 1 && other.startsWith(word));
    const found = words.slice(next, next + WORDS_MOVED_MAX + 1).findIndex(same);
    if (found < 0) continue;
    kept += 1;
    next += found + 1;
  }
  return kept / start.length >= CONTINUES_MIN;
}
