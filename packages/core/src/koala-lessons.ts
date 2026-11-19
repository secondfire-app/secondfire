import type { KoalaExamResult } from "./koala-memory-exam.js";

/**
 * Koala fork, memoria fase 5 blocco C: what a lesson must not carry, and when it may become
 * active for everyone. Both are checks written in code: the same text always gets the same
 * verdict, and the verdict says why, as codes that never repeat the data that was found.
 */
export const KOALA_LESSON_PRIVACY_REASONS = [
  "nome-cliente",
  "titolo-pratica",
  "nome-persona",
  "dato-di-pratica",
  "titolo-fonte",
  "email",
  "telefono",
  "iban",
  "codice-fiscale",
  "partita-iva",
  "importo",
  "data",
  "indirizzo-web",
  "citazione",
] as const;
export type KoalaLessonPrivacyReason = (typeof KOALA_LESSON_PRIVACY_REASONS)[number];

/** What the company knows that belongs to its clients: names, titles, values of facts. */
export type KoalaLessonKnownData = {
  clientNames: readonly string[];
  practiceTitles: readonly string[];
  personNames: readonly string[];
  factValues: readonly string[];
  sourceTitles: readonly string[];
};

export type KoalaLessonPrivacy = { clean: boolean; reasons: KoalaLessonPrivacyReason[] };

const MONTHS =
  "gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre";
const PATTERNS: ReadonlyArray<[KoalaLessonPrivacyReason, RegExp]> = [
  ["email", /[\w.+-]+@[\w-]+\.[\w.-]+/],
  ["indirizzo-web", /\bhttps?:\/\/|\bwww\.[\w-]+/i],
  ["iban", /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30}\b/],
  ["codice-fiscale", /\b[A-Z]{6}\d{2}[A-EHLMPR-T]\d{2}[A-Z]\d{3}[A-Z]\b/i],
  ["partita-iva", /\b\d{11}\b/],
  ["telefono", /(?:\+\d{1,3}[\s-]?)?\b\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/],
  ["importo", /(?:€|\beur(?:o)?\b)\s*\d|\d[\d.,]*\s*(?:€|\beur(?:o|i)?\b)/i],
  [
    "data",
    new RegExp(
      `\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b|\\b\\d{1,2}\\s+(?:${MONTHS})(?:\\s+\\d{4})?\\b`,
      "i",
    ),
  ],
  [
    "citazione",
    /\b(?:pagina|pag\.|paragrafo|par\.|passaggio|punto)\s*\d+|§\s*\d+|\bv\d+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i,
  ],
];

/** Lower case, without accents, every run of non-letters one space: how names are compared. */
export function koalaLessonWords(text: string): string {
  return ` ${text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;
}

/** Distinctive enough to name someone or something: not a single short or common word. */
function distinctive(value: string, allowNumbers: boolean): string | undefined {
  const words = koalaLessonWords(value).trim();
  if (words.length < 4) return undefined;
  if (!allowNumbers && !/\p{L}/u.test(words)) return undefined;
  if (/^\d+$/.test(words.replace(/ /g, "")) && words.replace(/ /g, "").length < 4) return undefined;
  return words;
}

/**
 * Whether a lesson carries a client's names, data or citations. A lesson that does stays
 * private to its practice; only a clean one can be proposed for everyone.
 */
export function koalaLessonPrivacy(text: string, known: KoalaLessonKnownData): KoalaLessonPrivacy {
  const reasons = new Set<KoalaLessonPrivacyReason>();
  const words = koalaLessonWords(text);
  const lists: ReadonlyArray<[KoalaLessonPrivacyReason, readonly string[], boolean]> = [
    ["nome-cliente", known.clientNames, false],
    ["titolo-pratica", known.practiceTitles, false],
    ["nome-persona", known.personNames, false],
    ["titolo-fonte", known.sourceTitles, false],
    ["dato-di-pratica", known.factValues, true],
  ];
  for (const [reason, values, allowNumbers] of lists)
    for (const value of values) {
      const needle = distinctive(value, allowNumbers);
      if (needle && words.includes(` ${needle} `)) reasons.add(reason);
      // A name with more than one word also counts when only its distinctive part is there.
      if (reason !== "dato-di-pratica")
        for (const part of (needle ?? "").split(" "))
          if (part.length >= 6 && !COMMON.has(part) && words.includes(` ${part} `))
            reasons.add(reason);
    }
  for (const [reason, pattern] of PATTERNS) if (pattern.test(text)) reasons.add(reason);
  const ordered = KOALA_LESSON_PRIVACY_REASONS.filter((reason) => reasons.has(reason));
  return { clean: ordered.length === 0, reasons: ordered };
}

/** Words common in names of companies and documents, never enough alone to name a client. */
const COMMON = new Set([
  "societa",
  "impresa",
  "officine",
  "servizi",
  "contratto",
  "contratti",
  "pratica",
  "cliente",
  "clienti",
  "fornitura",
  "manutenzione",
  "accordo",
  "lettera",
  "documento",
  "ordine",
  "verbale",
  "fattura",
  "fatture",
  "italia",
  "italiana",
  "gruppo",
  "studio",
]);

export type KoalaLessonExamVerdict = {
  passed: boolean;
  /** In plain Italian, for the person deciding: what got worse, with the numbers. */
  reasons: string[];
  baseline: KoalaLessonExamNumbers;
  candidate: KoalaLessonExamNumbers;
};
export type KoalaLessonExamNumbers = {
  total: number;
  correct: number;
  citationPrecision: number;
  seriousErrors: number;
};

const numbers = (result: KoalaExamResult): KoalaLessonExamNumbers => ({
  total: result.total,
  correct: result.correct,
  citationPrecision: Math.round(result.citationPrecision * 1000) / 1000,
  seriousErrors: result.seriousErrors.length,
});

/**
 * The gate of a lesson for everyone: on the held-out questions, with the lesson against without
 * it, no fewer correct answers, no lower citation precision, no more serious errors.
 */
export function koalaLessonExamVerdict(
  without: KoalaExamResult,
  withLesson: KoalaExamResult,
): KoalaLessonExamVerdict {
  const baseline = numbers(without);
  const candidate = numbers(withLesson);
  const reasons: string[] = [];
  if (!baseline.total) reasons.push("Nessuna domanda tenuta da parte: l'esame non si può fare.");
  if (candidate.correct < baseline.correct)
    reasons.push(
      `Risposte corrette: ${baseline.correct} su ${baseline.total} senza la lezione, ${candidate.correct} con la lezione.`,
    );
  if (candidate.citationPrecision < baseline.citationPrecision)
    reasons.push(
      `Precisione delle citazioni: ${pct(baseline.citationPrecision)} senza la lezione, ${pct(candidate.citationPrecision)} con la lezione.`,
    );
  if (candidate.seriousErrors > baseline.seriousErrors)
    reasons.push(
      `Errori gravi: ${baseline.seriousErrors} senza la lezione, ${candidate.seriousErrors} con la lezione.`,
    );
  return { passed: reasons.length === 0, reasons, baseline, candidate };
}

const pct = (value: number) => `${Math.round(value * 100)}%`;
