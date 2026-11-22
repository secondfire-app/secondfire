import { koalaItalianTermSet } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { MEASURE_CASE, measurePassageMatches, measureSources } from "./case/index.js";
import {
  MEASURE_HOLDOUT,
  MEASURE_QUESTION_TYPES,
  measureQuestions,
  measureResolveLabel,
} from "./questions/index.js";

/**
 * Koala fork, misura della memoria: the case and the questions are data, and these checks are
 * what makes the measure honest. They read no search result: they run before any arm.
 */
describe("the invented case «materie prime»", () => {
  const messages = MEASURE_CASE.chats.flatMap((chat) => chat.messages);

  it("is as large as the brief asks, in every store", () => {
    expect(MEASURE_CASE.chats.length).toBeGreaterThanOrEqual(60);
    expect(messages.length).toBeGreaterThanOrEqual(1500);
    expect(MEASURE_CASE.sheets.length).toBeGreaterThanOrEqual(40);
    expect(
      MEASURE_CASE.notes.reduce((count, document) => count + document.lines.length, 0),
    ).toBeGreaterThanOrEqual(150);
    expect(MEASURE_CASE.practice.facts.length).toBeGreaterThanOrEqual(80);
    for (const kind of ["privata", "condivisa", "gruppo"] as const)
      expect(MEASURE_CASE.chats.filter((chat) => chat.kind === kind).length).toBeGreaterThan(3);
  });

  it("is mostly noise, and the filler turns stay a minority", () => {
    const noise = MEASURE_CASE.chats.filter((chat) => chat.noise);
    expect(noise.length).toBeGreaterThan(MEASURE_CASE.chats.length / 2);
    expect(messages.filter((message) => message.filler).length).toBeLessThan(messages.length / 3);
  });

  it("is the same on every run: places, moments and filler come from fixed seeds", () => {
    const again = measureSources();
    expect(again.units.map((unit) => unit.ref)).toEqual(measureSources().units.map((u) => u.ref));
    expect(
      messages.every((message) => /^2026-(09|10|11)-\d\dT\d\d:\d\d:00\.000Z$/.test(message.at)),
    ).toBe(true);
  });

  it("names every place once, and every fact's passage exists", () => {
    const sources = measureSources();
    expect(new Set(sources.units.map((unit) => JSON.stringify(unit.ref))).size).toBe(
      sources.units.length,
    );
    const practice = MEASURE_CASE.practice;
    const labels = new Set(practice.facts.map((fact) => fact.label));
    for (const fact of practice.facts) {
      const [source, version, start] = fact.from;
      const passages = practice.sources.find((item) => item.key === source)?.versions[version - 1]
        ?.passages;
      expect(
        passages?.filter((text) => measurePassageMatches(text, start)).length,
        `${fact.label}: «${start}» in ${source} v${version}`,
      ).toBe(1);
      if (fact.replaces) expect(labels.has(fact.replaces), fact.label).toBe(true);
    }
    for (const sheet of MEASURE_CASE.sheets) expect(sheet.path).toMatch(/^[a-z0-9/-]+\.md$/);
  });
});

describe("the 150 questions", () => {
  const sources = measureSources();
  const questions = measureQuestions(sources);
  const text = (labels: readonly string[]) =>
    labels.map((label) => measureResolveLabel(label, sources).text);

  it("are 150, of five types, with unique names", () => {
    expect(questions).toHaveLength(150);
    expect(new Set(questions.map((question) => question.id)).size).toBe(150);
    const count = (type: string) => questions.filter((question) => question.type === type).length;
    expect(MEASURE_QUESTION_TYPES.map(count)).toEqual([30, 40, 25, 25, 30]);
  });

  it("keep 30% of every type apart, 45 in all, chosen by a fixed shuffle", () => {
    for (const type of MEASURE_QUESTION_TYPES)
      expect(
        questions.filter((question) => question.type === type && question.holdout).length,
      ).toBe(MEASURE_HOLDOUT[type]);
    expect(questions.filter((question) => question.holdout)).toHaveLength(45);
    expect(measureQuestions().map((question) => question.holdout)).toEqual(
      questions.map((question) => question.holdout),
    );
  });

  it("name at least one place that answers, except those nobody ever talked about", () => {
    for (const question of questions) {
      if (question.type === "senza") expect(question.expected.citations, question.id).toEqual([]);
      else expect(question.expected.citations.length, question.id).toBeGreaterThan(0);
      for (const old of question.expected.superseded)
        expect(
          question.expected.citations.some(
            (right) =>
              right.source === old.source &&
              right.locator === old.locator &&
              right.version === old.version,
          ),
          `${question.id}: una fonte non può essere giusta e superata insieme`,
        ).toBe(false);
    }
  });

  it("can be answered from the places they name: every expected word is written there", () => {
    const missing: string[] = [];
    for (const question of questions) {
      if (question.type === "senza") continue;
      const places = text(question.labels.sources).join("\n").toLocaleLowerCase("it");
      for (const part of question.expected.answerIncludes)
        if (!places.includes(part.toLocaleLowerCase("it")))
          missing.push(`${question.id}: «${part}» non è in nessuna fonte attesa`);
    }
    expect(missing).toEqual([]);
  });

  it("«parole diverse»: a question shares no full word with any of its sources", () => {
    const shared: string[] = [];
    for (const question of questions.filter((item) => item.type === "diversa")) {
      const words = koalaItalianTermSet(question.question);
      for (const label of question.labels.sources) {
        const place = new Set(koalaItalianTermSet(measureResolveLabel(label, sources).text));
        const common = words.filter((word) => place.has(word));
        if (common.length) shared.push(`${question.id} e ${label}: ${common.join(", ")}`);
      }
    }
    expect(shared).toEqual([]);
  });

  it("«parola esatta»: a question shares at least two full words with one of its sources", () => {
    const loose: string[] = [];
    for (const question of questions.filter((item) => item.type === "esatta")) {
      const words = koalaItalianTermSet(question.question);
      const best = Math.max(
        ...text(question.labels.sources).map((place) => {
          const terms = new Set(koalaItalianTermSet(place));
          return words.filter((word) => terms.has(word)).length;
        }),
      );
      if (best < 2) loose.push(`${question.id}: ${best}`);
    }
    expect(loose).toEqual([]);
  });

  it("«senza risposta»: the distinctive word of the question is nowhere in the case", () => {
    // What each question is about, in one or two words that would give an answer away.
    const never: Record<string, string[]> = {
      s01: ["assicurazione per il capannone", "polizza"],
      s02: ["fornitore di rame"],
      s03: ["prezzo dello zinco", "zinco a"],
      s04: ["polonia"],
      s05: ["fotovoltaico"],
      s06: ["brevetto"],
      s07: ["francia"],
      s08: ["cassa integrazione"],
      s09: ["premio di produzione"],
      s10: ["colonnin"],
      s11: ["cambiare commercialista"],
      s12: ["depuratore"],
      s13: ["14001"],
      s14: ["bronzo"],
      s20: ["mutuo"],
      s21: ["stipendio a paolo", "stipendio di paolo"],
      s22: ["negozio online", "vendita online"],
      s23: ["olio da taglio", "lubrorefrigerante"],
      s25: ["contratto dei telefoni", "fibra"],
      s26: ["rifiuti speciali"],
      s30: ["senza piombo"],
    };
    const all = sources.units.map((unit) => unit.text.toLocaleLowerCase("it")).join("\n");
    for (const [id, words] of Object.entries(never))
      for (const word of words) expect(all.includes(word), `${id}: «${word}»`).toBe(false);
  });
});
