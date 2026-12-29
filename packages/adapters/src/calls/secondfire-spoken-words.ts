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

/** Whether a spoken line can be those words told in another way: it has at least one of them. */
export function mayTell(text: string, given: string[]): boolean {
  return !given.length || spokenWords(text).some((word) => given.includes(word));
}

/** What is left to read after this line. Reading goes in order. */
export function leftToRead(text: string, given: string[]): string[] {
  let next = 0;
  for (const word of spokenWords(text)) next = given.indexOf(word, next) + 1 || next;
  return given.slice(next);
}
