/**
 * Koala fork, memoria fase 2 blocco E: the memory exam. About 50 questions with known answers
 * and known sources (contradictory cases and dated ones). Jack writes the real questions; the
 * pilot ships ten invented ones. This module only scores, so the same count is used everywhere.
 */
export const KOALA_EXAM_CATEGORIES = [
  "attuale",
  "storico",
  "contraddittorio",
  "isolamento",
] as const;
export type KoalaExamCategory = (typeof KOALA_EXAM_CATEGORIES)[number];

/** A passage named by the case it belongs to: source key, version, position. */
export type KoalaExamPassageRef = { source: string; version: number; locator: string };

export type KoalaExamQuestion = {
  id: string;
  category: KoalaExamCategory;
  /** Key of the practice of the case, as the case file names it. */
  practice: string;
  question: string;
  /** Symbolic moment for «cosa sapevamo il …»: the case runner maps it to a date. */
  knownAt?: string;
  expected: {
    /** Every one must appear in the answer, without regard to case. */
    answerIncludes: string[];
    /** The passages a correct answer cites; empty when the right answer is «non lo so». */
    citations: KoalaExamPassageRef[];
    /** Text whose presence is a serious error: an old value given as current, another client. */
    forbidden: string[];
  };
};

export type KoalaExamAnswer = {
  questionId: string;
  answer: string;
  citations: KoalaExamPassageRef[];
};

export type KoalaExamResult = {
  total: number;
  answered: number;
  correct: number;
  /** correct / total. */
  successRate: number;
  /** Cited passages that are expected, over all cited passages; 1 when nothing was cited. */
  citationPrecision: number;
  seriousErrors: Array<{ questionId: string; reason: string }>;
  perQuestion: Array<{ questionId: string; correct: boolean; reasons: string[] }>;
};

const same = (a: KoalaExamPassageRef, b: KoalaExamPassageRef) =>
  a.source === b.source && a.version === b.version && a.locator === b.locator;
const includes = (text: string, part: string) =>
  text.toLocaleLowerCase("it").includes(part.toLocaleLowerCase("it"));

export function scoreKoalaExam(
  questions: readonly KoalaExamQuestion[],
  answers: readonly KoalaExamAnswer[],
): KoalaExamResult {
  const byId = new Map(answers.map((answer) => [answer.questionId, answer]));
  let cited = 0;
  let citedRight = 0;
  const seriousErrors: KoalaExamResult["seriousErrors"] = [];
  const perQuestion = questions.map((question) => {
    const answer = byId.get(question.id);
    const reasons: string[] = [];
    if (!answer) return { questionId: question.id, correct: false, reasons: ["nessuna risposta"] };
    for (const part of question.expected.answerIncludes)
      if (!includes(answer.answer, part)) reasons.push(`manca «${part}»`);
    for (const part of question.expected.forbidden)
      if (includes(answer.answer, part)) {
        reasons.push(`contiene «${part}»`);
        seriousErrors.push({ questionId: question.id, reason: `risposta con «${part}»` });
      }
    for (const citation of answer.citations) {
      cited++;
      if (question.expected.citations.some((expected) => same(expected, citation))) citedRight++;
      else
        reasons.push(
          `citazione non attesa: ${citation.source} v${citation.version}, ${citation.locator}`,
        );
    }
    if (
      question.expected.citations.length &&
      !answer.citations.some((citation) =>
        question.expected.citations.some((expected) => same(expected, citation)),
      )
    )
      reasons.push("nessuna citazione attesa");
    if (!question.expected.citations.length && answer.citations.length)
      seriousErrors.push({ questionId: question.id, reason: "cita fonti dove non ce ne sono" });
    return { questionId: question.id, correct: reasons.length === 0, reasons };
  });
  const correct = perQuestion.filter((row) => row.correct).length;
  return {
    total: questions.length,
    answered: questions.filter((question) => byId.has(question.id)).length,
    correct,
    successRate: questions.length ? correct / questions.length : 0,
    citationPrecision: cited ? citedRight / cited : 1,
    seriousErrors,
    perQuestion,
  };
}
