import { describe, expect, it } from "vitest";
import type { KoalaExamQuestion } from "./koala-memory-exam.js";
import { scoreKoalaExam } from "./koala-memory-exam.js";

const v2 = { source: "contratto", version: 2, locator: "paragrafo 2" };
const v1 = { source: "contratto", version: 1, locator: "pagina 1, passaggio 2" };
const questions: KoalaExamQuestion[] = [
  {
    id: "durata",
    category: "attuale",
    practice: "officine",
    question: "Qual è la durata?",
    expected: { answerIncludes: ["24 mesi"], citations: [v2], forbidden: ["12 mesi"] },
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
      { questionId: "durata", reason: "risposta con «12 mesi»" },
      { questionId: "isolamento", reason: "risposta con «Panificio»" },
      { questionId: "isolamento", reason: "cita fonti dove non ce ne sono" },
    ]);
    expect(result.perQuestion.find((row) => row.questionId === "storico")?.reasons).toEqual([
      "nessuna risposta",
    ]);
    expect(result.perQuestion[0]!.reasons).toEqual([
      "manca «24 mesi»",
      "contiene «12 mesi»",
      "citazione non attesa: contratto v1, pagina 1, passaggio 2",
      "nessuna citazione attesa",
    ]);
  });

  it("counts precision over every citation, half right", () => {
    const result = scoreKoalaExam(questions.slice(0, 1), [
      { questionId: "durata", answer: "24 mesi", citations: [v2, v1] },
    ]);
    expect(result.citationPrecision).toBe(0.5);
    expect(result.correct).toBe(0);
  });
});
