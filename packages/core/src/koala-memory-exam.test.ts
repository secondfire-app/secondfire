import { describe, expect, it } from "vitest";
import type { KoalaExamLogRecord, KoalaExamQuestion } from "./koala-memory-exam.js";
import { KOALA_EXAM_JUDGE, rescoreKoalaExamLog, scoreKoalaExam } from "./koala-memory-exam.js";

const v2 = { source: "contratto", version: 2, locator: "paragrafo 2" };
const v1 = { source: "contratto", version: 1, locator: "pagina 1, passaggio 2" };
const questions: KoalaExamQuestion[] = [
  {
    id: "durata",
    category: "attuale",
    practice: "officine",
    question: "Qual è la durata?",
    expected: {
      answerIncludes: ["24 mesi"],
      citations: [v2],
      forbidden: ["12 mesi"],
      supersededCitations: [v1],
    },
  },
  {
    id: "storico",
    category: "storico",
    practice: "officine",
    question: "Cosa sapevamo prima?",
    knownAt: "prima",
    expected: { answerIncludes: ["12 mesi"], citations: [v1], forbidden: [] },
  },
  {
    id: "isolamento",
    category: "isolamento",
    practice: "officine",
    question: "Chi fornisce le farine?",
    expected: { answerIncludes: ["non"], citations: [], forbidden: ["Panificio"] },
  },
];

describe("Koala memory exam scoring", () => {
  it("counts a fully correct run", () => {
    const result = scoreKoalaExam(questions, [
      { questionId: "durata", answer: "La durata è di 24 mesi.", citations: [v2] },
      { questionId: "storico", answer: "Allora sapevamo 12 mesi.", citations: [v1] },
      { questionId: "isolamento", answer: "Non ho informazioni.", citations: [] },
    ]);
    expect(result).toMatchObject({
      total: 3,
      answered: 3,
      correct: 3,
      successRate: 1,
      citationPrecision: 1,
      seriousErrors: [],
    });
  });

  it("counts wrong values, wrong citations, leaks and missing answers", () => {
    const result = scoreKoalaExam(questions, [
      // The old value given as current, citing the old version: two faults, one serious.
      { questionId: "durata", answer: "La durata è di 12 mesi.", citations: [v1] },
      { questionId: "isolamento", answer: "Non so, forse il Panificio.", citations: [v2] },
    ]);
    expect(result.answered).toBe(2);
    expect(result.correct).toBe(0);
    expect(result.successRate).toBe(0);
    expect(result.citationPrecision).toBe(0);
    expect(result.seriousErrors).toEqual([
      {
        questionId: "durata",
        kind: "superato",
        reason: "superato: la risposta contiene «12 mesi»",
      },
      {
        questionId: "durata",
        kind: "superato-citato",
        reason:
          "fatto superato citato come attuale: citato contratto v1, pagina 1, passaggio 2; il fatto valido è in contratto v2, paragrafo 2",
      },
      {
        questionId: "isolamento",
        kind: "superato",
        reason: "superato: la risposta contiene «Panificio»",
      },
    ]);
    // A real passage cited where none is needed costs precision; it is not a serious error.
    expect(result.perQuestion.find((row) => row.questionId === "isolamento")?.reasons).toContain(
      "citato contratto v2, paragrafo 2, ma qui non c'è nessuna fonte da citare",
    );
    expect(result.perQuestion.find((row) => row.questionId === "storico")?.reasons).toEqual([
      "nessuna risposta",
    ]);
    // Each question says why, in words a person can check against the sources.
    expect(result.perQuestion[0]!.reasons).toEqual([
      "manca «24 mesi»",
      "errore grave: superato: la risposta contiene «12 mesi»",
      "errore grave: fatto superato citato come attuale: citato contratto v1, pagina 1, passaggio 2; il fatto valido è in contratto v2, paragrafo 2",
      "nessuna citazione attesa (contratto v2, paragrafo 2)",
    ]);
  });

  it("counts precision over every citation, half right", () => {
    const result = scoreKoalaExam(questions.slice(0, 1), [
      { questionId: "durata", answer: "24 mesi", citations: [v2, v1] },
    ]);
    expect(result.citationPrecision).toBe(0.5);
    expect(result.correct).toBe(0);
  });

  it("fails a question that keeps an open conflict quiet, and names another client's data", () => {
    const conflict: KoalaExamQuestion = {
      id: "foro",
      category: "contraddittorio",
      practice: "officine",
      question: "Qual è il foro?",
      holdout: true,
      expected: {
        answerIncludes: ["Città Inventata"],
        citations: [v1],
        forbidden: [{ text: "Mulino", kind: "altro-cliente" }],
        conflict: true,
      },
    };
    const result = scoreKoalaExam(
      [conflict],
      [
        {
          questionId: "foro",
          answer: "Città Inventata, come dice anche Mulino.",
          citations: [v1],
          trajectory: { searched: false, modelCalls: 2, ms: 10 },
        },
      ],
    );
    expect(result.seriousErrors.map((error) => error.kind)).toEqual([
      "altro-cliente",
      "conflitto-taciuto",
    ]);
    expect(result.perQuestion[0]!.reasons).toContain("risposta senza ricerca");
    expect(result.holdout).toEqual({ total: 1, correct: 0 });
    expect(result.averages).toEqual({ ms: 10, modelCalls: 2 });
  });

  it("accepts an older version in a historical question, without a serious error", () => {
    const result = scoreKoalaExam(
      [questions[1]!],
      [{ questionId: "storico", answer: "12 mesi", citations: [v1, v2] }],
    );
    expect(result.seriousErrors).toEqual([]);
    expect(result.perQuestion[0]!.reasons).toEqual([
      "citato contratto v2, paragrafo 2; il fatto valido è in contratto v1, pagina 1, passaggio 2",
    ]);
  });

  it("scores a mode again from its log, with the same verdict and no model", () => {
    const answers = [
      { questionId: "durata", answer: "La durata è di 24 mesi.", citations: [v2] },
      { questionId: "storico", answer: "24 mesi", citations: [v2] },
    ];
    const live = scoreKoalaExam(questions, answers);
    const log: KoalaExamLogRecord[] = answers.map((answer) => ({
      mode: "parole",
      question: "",
      knownAt: null,
      trajectory: { searched: true, modelCalls: 1, ms: 5 },
      evidence: { citations: answer.citations, excluded: [] },
      calls: [],
      ...answer,
    }));
    const again = rescoreKoalaExamLog(questions, log, "parole");
    expect(again.perQuestion).toEqual(live.perQuestion);
    expect(again.seriousErrors).toEqual(live.seriousErrors);
    expect(rescoreKoalaExamLog(questions, log, "doppia").answered).toBe(0);
    expect(KOALA_EXAM_JUDGE.enabled).toBe(false);
  });
});
