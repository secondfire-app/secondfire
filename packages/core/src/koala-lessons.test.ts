import { describe, expect, it } from "vitest";
import { koalaLessonExamVerdict, koalaLessonPrivacy } from "./koala-lessons.js";
import type { KoalaExamResult } from "./koala-memory-exam.js";

const known = {
  clientNames: ["Officine Inventate S.r.l.", "Panificio Immaginario"],
  practiceTitles: ["Contratto di manutenzione 2026"],
  personNames: ["Ada Inventata"],
  factValues: ["24 mesi", "1.200 euro al mese"],
  sourceTitles: ["Lettera del fornitore"],
};

const result = (correct: number, precision: number, serious: number): KoalaExamResult => ({
  total: 8,
  answered: 8,
  correct,
  successRate: correct / 8,
  citationPrecision: precision,
  seriousErrors: Array.from({ length: serious }, (_, index) => ({
    questionId: `q${index}`,
    kind: "superato" as const,
    reason: "inventato",
  })),
  perQuestion: [],
  holdout: { total: 8, correct },
  averages: null,
});

describe("Koala lessons, checks written in code", () => {
  it("keeps a reusable rule without client data clean", () => {
    expect(
      koalaLessonPrivacy(
        "Quando la domanda chiede il valore di oggi, rispondi con il fatto in vigore e cita la fonte.",
        known,
      ),
    ).toEqual({ clean: true, reasons: [] });
  });

  it("finds names, data and citations of a client, and says only what kind", () => {
    const found = koalaLessonPrivacy(
      "Per le officine inventate la durata è 24 mesi (contratto v2, paragrafo 2); scrivere a ada@example.test, IBAN IT60X0542811101000000123456, 1.200 euro.",
      known,
    );
    expect(found.clean).toBe(false);
    expect(found.reasons).toEqual(
      expect.arrayContaining([
        "nome-cliente",
        "dato-di-pratica",
        "email",
        "iban",
        "importo",
        "citazione",
      ]),
    );
    expect(found.reasons.join(" ")).not.toContain("Officine");
    expect(koalaLessonPrivacy("Chiedi conferma ad Ada Inventata.", known).reasons).toContain(
      "nome-persona",
    );
    expect(koalaLessonPrivacy("Rinnova il 15 marzo 2026.", known).reasons).toContain("data");
  });

  it("passes a lesson that worsens nothing and keeps the reason of one that does", () => {
    expect(koalaLessonExamVerdict(result(6, 0.9, 0), result(6, 0.9, 0)).passed).toBe(true);
    expect(koalaLessonExamVerdict(result(6, 0.9, 0), result(7, 0.95, 0)).passed).toBe(true);
    const worse = koalaLessonExamVerdict(result(6, 0.9, 0), result(2, 0.5, 1));
    expect(worse.passed).toBe(false);
    expect(worse.reasons).toEqual([
      "Risposte corrette: 6 su 8 senza la lezione, 2 con la lezione.",
      "Precisione delle citazioni: 90% senza la lezione, 50% con la lezione.",
      "Errori gravi: 0 senza la lezione, 1 con la lezione.",
    ]);
  });
});
