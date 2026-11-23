import { describe, expect, it } from "vitest";
import { measureSources } from "../case/index.js";
import { measureNewTimeQuestions, measureQuestions } from "./index.js";

describe("misura della memoria: le 30 domande nuove sul tempo", () => {
  const sources = measureSources();
  const added = measureNewTimeQuestions(sources);
  const old = measureQuestions(sources);

  it("are thirty, each with a source of the case and words to find in the answer", () => {
    expect(added).toHaveLength(30);
    expect(new Set(added.map((question) => question.id)).size).toBe(30);
    for (const question of added) {
      expect(question.expected.citations.length, question.id).toBeGreaterThan(0);
      expect(question.expected.answerIncludes.length, question.id).toBeGreaterThan(0);
    }
  });

  it("leave the 150 questions and the ones kept apart as they were", () => {
    expect(old).toHaveLength(150);
    expect(old.filter((question) => question.holdout)).toHaveLength(45);
    const known = new Set(old.map((question) => question.id));
    const asked = new Set(old.map((question) => question.question));
    for (const question of added) {
      expect(known.has(question.id), question.id).toBe(false);
      expect(asked.has(question.question), question.id).toBe(false);
    }
  });

  it("never expect a place both as the right one and as the replaced one", () => {
    const key = (ref: { source: string; version: number; locator: string }) =>
      `${ref.source}|${ref.version}|${ref.locator}`;
    for (const question of added) {
      const right = new Set(question.expected.citations.map(key));
      for (const replaced of question.expected.superseded)
        expect(right.has(key(replaced)), question.id).toBe(false);
    }
  });

  it("find the words of the answer in at least one expected source", () => {
    const text = new Map(
      sources.units.map((unit) => [
        `${unit.ref.source}|${unit.ref.version}|${unit.ref.locator}`,
        unit.text.toLowerCase(),
      ]),
    );
    for (const question of added) {
      const found = question.expected.citations.some((ref) =>
        question.expected.answerIncludes.every((word) =>
          text.get(`${ref.source}|${ref.version}|${ref.locator}`)!.includes(word.toLowerCase()),
        ),
      );
      expect(found, question.id).toBe(true);
    }
  });
});
