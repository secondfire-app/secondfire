import { describe, expect, it } from "vitest";
import { measureSources } from "../case/index.js";
import {
  measureBlindQuestions,
  measureNewTimeQuestions,
  measureQuestions,
  measureSecondBlindQuestions,
} from "./index.js";

describe("misura della memoria: le seconde 40 domande cieche", () => {
  const sources = measureSources();
  const blind = measureSecondBlindQuestions(sources);

  it("are forty: 15 with other words, 12 without an answer, 13 about time", () => {
    const count = (type: string) => blind.filter((question) => question.type === type).length;
    expect(blind).toHaveLength(40);
    expect([count("diversa"), count("senza"), count("tempo")]).toEqual([15, 12, 13]);
    expect(new Set(blind.map((question) => question.id)).size).toBe(40);
  });

  it("name sources of the case, and none where the answer is «non ne abbiamo parlato»", () => {
    for (const question of blind) {
      if (question.type === "senza") {
        expect(question.expected.citations, question.id).toEqual([]);
        expect(question.expected.answerIncludes, question.id).toEqual(["non ne abbiamo parlato"]);
      } else expect(question.expected.citations.length, question.id).toBeGreaterThan(0);
    }
  });

  it("repeat no question already asked", () => {
    const before = [
      ...measureQuestions(sources),
      ...measureNewTimeQuestions(sources),
      ...measureBlindQuestions(sources),
    ];
    const asked = new Set(before.map((question) => question.question));
    const ids = new Set(before.map((question) => question.id));
    for (const question of blind) {
      expect(asked.has(question.question), question.id).toBe(false);
      expect(ids.has(question.id), question.id).toBe(false);
    }
  });
});
