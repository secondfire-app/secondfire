/**
 * Koala fork, memoria fase 3: the words of Italian practice memory, as the server reduces them
 * before searching. Without a dependency: a light stemmer (plural and gender endings, the
 * «-che/-ghe» spelling) and a short stop list. The same reduction makes the blind index of
 * encrypted rows and the query that searches it, and it scores every candidate, so a word
 * matches in the same way with content encryption on or off.
 */

/** Articles, prepositions, pronouns, auxiliaries and question words: they find everything. */
const STOP_WORDS = new Set(
  `a ad al alla alle allo agli ai all anche ancora avere aveva avevano c che chi ci cio come con
  col coi cosa cui da dal dalla dalle dallo dagli dai dall degli dei del della delle dello dell
  di dove e ed era erano essere fa gli ha hanno ho i il in io la le lei li lo loro lui ma mi ne
  negli nei nel nella nelle nello nell no noi non nostra nostro o oppure per perche piu poi qual
  quale quali quando quanta quante quanti quanto quella quelle quelli quello questa queste questi
  questo se si sia siamo siete sono stata stati stato su sua sue sugli sui sul sulla sulle sullo
  sull suo suoi ti tra tu tua tuo tutti tutto un una uno vi voi`
    .split(/\s+/)
    .filter(Boolean),
);

/** Letters without accents and digits, lower case: «Città» and «citta» are one word. */
export function koalaItalianWords(text: string): string[] {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/**
 * «contratto», «contratti» → «contratt»; «banche», «banca» → «banc»; numbers stay whole.
 * Words of three letters or fewer are kept as they are.
 */
export function koalaItalianStem(word: string): string {
  if (/^\p{N}+$/u.test(word) || word.length <= 3) return word;
  let stem = word;
  if (/(?:che|chi|ghe|ghi)$/.test(stem)) stem = stem.slice(0, -2);
  else if (/[aeio]$/.test(stem)) stem = stem.slice(0, -1);
  return stem;
}

/**
 * The searchable terms of a text, in order, repeats kept (they count for the score). Single
 * letters are left out unless they are digits: the «l» of «l'importo» or of «S.r.l.» would
 * otherwise join unrelated rows.
 */
export function koalaItalianTerms(text: string): string[] {
  return koalaItalianWords(text)
    .filter((word) => !STOP_WORDS.has(word) && (word.length > 1 || /\p{N}/u.test(word)))
    .map(koalaItalianStem);
}

/** Distinct terms, for the blind index and for the query. */
export function koalaItalianTermSet(text: string): string[] {
  return [...new Set(koalaItalianTerms(text))];
}
