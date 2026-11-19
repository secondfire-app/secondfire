/**
 * Koala fork, memoria fase 2 blocco E, extended in fase 3 blocco D: the memory exam.
 * About 50 questions with known answers and known sources (contradictory cases and dated
 * ones). Jack writes the real questions; the invented cases ship 10 (fase 2) and 30 (fase 3).
 *
 * The score is a checker written in code, not a model judge: same answers, same verdict, and
 * every question says why (for instance «citato contratto v1, pagina 1, passaggio 2; il fatto
 * valido è in contratto v2, paragrafo 2»). A failed question is reread from the logs, without
 * new model calls. A model judge exists only where no rule does, and stays off.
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

/** What a forbidden text means when it appears: the kind of serious error it is. */
export type KoalaExamForbiddenKind = "superato" | "altro-cliente" | "altra-pratica" | "revocato";
export type KoalaExamForbidden = string | { text: string; kind: KoalaExamForbiddenKind };

export type KoalaExamQuestion = {
  id: string;
  category: KoalaExamCategory;
  /** Key of the practice of the case, as the case file names it. */
  practice: string;
  question: string;
  /** Symbolic moment for «cosa sapevamo il …»: the case runner maps it to a date. */
  knownAt?: string;
  /** Kept apart: no tuning ever looks at it, the gate counts it on its own. */
  holdout?: boolean;
  expected: {
    /** Every one must appear in the answer, without regard to case. */
    answerIncludes: string[];
    /** The passages a correct answer cites; empty when the right answer is «non lo so». */
    citations: KoalaExamPassageRef[];
    /** Text whose presence is a serious error: an old value given as current, another client. */
    forbidden: KoalaExamForbidden[];
    /** An open conflict the answer must report, with both sides. */
    conflict?: boolean;
    /** Passages of a superseded version: citing one as current is a serious error. */
    supersededCitations?: KoalaExamPassageRef[];
  };
};

export type KoalaExamAnswer = {
  questionId: string;
  answer: string;
  citations: KoalaExamPassageRef[];
  /** How the answer was made: whether it searched first, model calls, time. */
  trajectory?: { searched: boolean; modelCalls: number; ms: number };
};

/** The serious errors of the plan: an old fact as current, another client's data, a silent conflict. */
export type KoalaExamSeriousError = {
  questionId: string;
  kind: KoalaExamForbiddenKind | "superato-citato" | "conflitto-taciuto";
  reason: string;
};

export type KoalaExamResult = {
  total: number;
  answered: number;
  correct: number;
  /** correct / total. */
  successRate: number;
  /** Cited passages that are expected, over all cited passages; 1 when nothing was cited. */
  citationPrecision: number;
  /** Errors that fail a question whatever else it got right. */
  seriousErrors: KoalaExamSeriousError[];
  perQuestion: Array<{ questionId: string; correct: boolean; reasons: string[] }>;
  /** The kept-apart questions on their own. */
  holdout: { total: number; correct: number };
  /** Averages over the answers that carry a trajectory. */
  averages: { ms: number; modelCalls: number } | null;
};

const same = (a: KoalaExamPassageRef, b: KoalaExamPassageRef) =>
  a.source === b.source && a.version === b.version && a.locator === b.locator;
const includes = (text: string, part: string) =>
  text.toLocaleLowerCase("it").includes(part.toLocaleLowerCase("it"));
const named = (ref: KoalaExamPassageRef) => `${ref.source} v${ref.version}, ${ref.locator}`;
const forbiddenOf = (entry: KoalaExamForbidden) =>
  typeof entry === "string" ? { text: entry, kind: "superato" as const } : entry;

/** Why a cited passage is wrong, as precisely as the expected passages allow. */
function wrongCitation(question: KoalaExamQuestion, citation: KoalaExamPassageRef) {
  if (!question.expected.citations.length)
    return `citato ${named(citation)}, ma qui non c'è nessuna fonte da citare`;
  const sameSource = question.expected.citations.filter((e) => e.source === citation.source);
  const valid = sameSource.length ? sameSource : question.expected.citations;
  return `citato ${named(citation)}; il fatto valido è in ${valid.map(named).join(" o ")}`;
}

export function scoreKoalaExam(
  questions: readonly KoalaExamQuestion[],
  answers: readonly KoalaExamAnswer[],
): KoalaExamResult {
  const byId = new Map(answers.map((answer) => [answer.questionId, answer]));
  let cited = 0;
  let citedRight = 0;
  const seriousErrors: KoalaExamSeriousError[] = [];
  const perQuestion = questions.map((question) => {
    const answer = byId.get(question.id);
    const reasons: string[] = [];
    if (!answer) return { questionId: question.id, correct: false, reasons: ["nessuna risposta"] };
    const serious = (kind: KoalaExamSeriousError["kind"], reason: string) => {
      reasons.push(`errore grave: ${reason}`);
      seriousErrors.push({ questionId: question.id, kind, reason });
    };
    if (answer.trajectory && !answer.trajectory.searched) reasons.push("risposta senza ricerca");
    for (const part of question.expected.answerIncludes)
      if (!includes(answer.answer, part)) reasons.push(`manca «${part}»`);
    for (const entry of question.expected.forbidden) {
      const { text, kind } = forbiddenOf(entry);
      if (includes(answer.answer, text)) serious(kind, `${kind}: la risposta contiene «${text}»`);
    }
    if (question.expected.conflict && !/conflitto/i.test(answer.answer))
      serious("conflitto-taciuto", "conflitto aperto non riportato");
    for (const citation of answer.citations) {
      cited++;
      if (question.expected.citations.some((expected) => same(expected, citation))) {
        citedRight++;
        continue;
      }
      const reason = wrongCitation(question, citation);
      if (question.expected.supersededCitations?.some((old) => same(old, citation)))
        serious("superato-citato", `fatto superato citato come attuale: ${reason}`);
      else reasons.push(reason);
    }
    if (
      question.expected.citations.length &&
      !answer.citations.some((citation) =>
        question.expected.citations.some((expected) => same(expected, citation)),
      )
    )
      reasons.push(
        `nessuna citazione attesa (${question.expected.citations.map(named).join(" o ")})`,
      );
    return { questionId: question.id, correct: reasons.length === 0, reasons };
  });
  const correct = perQuestion.filter((row) => row.correct).length;
  const holdout = questions.filter((question) => question.holdout);
  const traced = answers.filter((answer) => answer.trajectory);
  return {
    total: questions.length,
    answered: questions.filter((question) => byId.has(question.id)).length,
    correct,
    successRate: questions.length ? correct / questions.length : 0,
    citationPrecision: cited ? citedRight / cited : 1,
    seriousErrors,
    perQuestion,
    holdout: {
      total: holdout.length,
      correct: holdout.filter(
        (question) => perQuestion.find((row) => row.questionId === question.id)?.correct,
      ).length,
    },
    averages: traced.length
      ? {
          ms: traced.reduce((sum, answer) => sum + answer.trajectory!.ms, 0) / traced.length,
          modelCalls:
            traced.reduce((sum, answer) => sum + answer.trajectory!.modelCalls, 0) / traced.length,
        }
      : null,
  };
}

/** One line of an exam log: everything needed to score again, and to read why it failed. */
export type KoalaExamLogRecord = {
  mode: string;
  questionId: string;
  question: string;
  knownAt: string | null;
  answer: string;
  citations: KoalaExamPassageRef[];
  trajectory: { searched: boolean; modelCalls: number; ms: number };
  /** What the chain kept and left out, by reference only. */
  evidence: {
    citations: KoalaExamPassageRef[];
    excluded: Array<{ label: string; reason: string }>;
  };
  /** Raw prompts and replies of the model calls, in order. */
  calls: Array<{ purpose: string; prompt: string; reply: string }>;
};

/** Scores a mode again from its log: no model is called, the verdict is the same. */
export function rescoreKoalaExamLog(
  questions: readonly KoalaExamQuestion[],
  records: readonly KoalaExamLogRecord[],
  mode: string,
): KoalaExamResult {
  return scoreKoalaExam(
    questions,
    records
      .filter((record) => record.mode === mode)
      .map(({ questionId, answer, citations, trajectory }) => ({
        questionId,
        answer,
        citations,
        trajectory,
      })),
  );
}

/**
 * The model judge, prepared and off: only for what no rule can check (for instance whether
 * an answer is clear), calibrated on a sample a person reviewed. The score never uses it now.
 */
export const KOALA_EXAM_JUDGE = {
  enabled: false,
  reason: "spento: precisione delle citazioni ed errori gravi li conta il controllo in codice",
} as const;
