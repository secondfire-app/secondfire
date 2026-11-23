import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { koalaFakeFingerprintModel } from "@rakazo/adapters";
import { afterAll, describe, expect, it } from "vitest";
import type { MeasureAgentModel } from "./agent.js";
import { measureAgentSearch, measureMemoryTool, measureScriptedAgent } from "./agent.js";
import { measureSources } from "./case/index.js";
import type { MeasureUnit } from "./corpus.js";
import { measureChunks, measureReadable, measureRefKey } from "./corpus.js";
import { measureArmReport, measureBestOfGroup, measureTypo, runMeasureArm } from "./engine.js";
import {
  MEASURE_COHERENCE_MIN,
  measureFingerprintCoherence,
  measureFingerprints,
  measureIsLocalAddress,
  measureLocalFingerprintModel,
  measureSavedFingerprintModel,
} from "./fingerprints.js";
import { MEASURE_CHOICES, MEASURE_MODELS, MEASURE_RECENCY, MEASURE_WEIGHTS } from "./part2.js";
import { measureQuestions } from "./questions/index.js";
import type { MeasureRecord } from "./score.js";
import { measureFirstRank, measureThreshold, scoreMeasure } from "./score.js";
import type { MeasureSearch } from "./search.js";
import {
  measureFuzzyKeywordSearch,
  measureIndex,
  measureKeywordSearch,
  measureMeaningSearch,
  measureRankFusion,
  measureReranked,
  measureWeightedFusion,
  measureWithRecency,
} from "./search.js";
import { measureOneWord } from "./today.js";

/**
 * Koala fork, misura della memoria: the parts of the engine that need no database. The case is
 * read straight from its data here; the command reads it back from the stores.
 */
const units: MeasureUnit[] = measureSources().units.map((unit) => ({
  key: measureRefKey(unit.ref),
  ref: unit.ref,
  deposit: unit.deposit,
  text: unit.text,
  day: unit.day,
  readers: unit.readers,
  byPerson: unit.byPerson,
}));
const questions = measureQuestions();
const byId = (id: string) => questions.find((question) => question.id === id)!;
const out: string[] = [];
afterAll(async () => {
  for (const directory of out) await rm(directory, { recursive: true, force: true });
});

describe("pieces of long texts", () => {
  it("leaves a short text whole and cuts a long one at paragraphs, under the limit", () => {
    expect(measureChunks("Una riga sola.")).toEqual(["Una riga sola."]);
    const manual = units.find((unit) =>
      unit.key.startsWith("foglio:produzione/manuale-reparto.md"),
    )!;
    const chunks = measureChunks(manual.text);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) expect(chunk.split(/\s+/).length).toBeLessThanOrEqual(110);
    // Nothing is lost: every word of the sheet is in some piece.
    expect(chunks.join(" ").split(/\s+/).sort()).toEqual(manual.text.split(/\s+/).sort());
    // A heading stays with the paragraph under it.
    expect(chunks.some((chunk) => /## Il truciolo\n.*uncino/s.test(chunk))).toBe(true);
  });
});

describe("the search by words over every store", () => {
  const search = measureKeywordSearch(measureIndex(units));

  it("finds a place by its own words, in any store, and is the same on every run", async () => {
    const first = await search("codice cliente Metalli Brennero");
    expect(first.hits[0]!.ref).toEqual(byId("e01").expected.citations[0]);
    expect(first.modelCalls).toBe(0);
    expect(await search("codice cliente Metalli Brennero")).toEqual(first);
    const sheet = await search("pressione massima di esercizio della valvola");
    expect(sheet.hits.some((hit) => hit.ref.source === "foglio:prodotti/valvola-v12.md")).toBe(
      true,
    );
  });

  it("returns nothing, with no strength, when no word of the question is in the case", async () => {
    expect(await search("xilofono zanzibar")).toEqual({ hits: [], confidence: 0, modelCalls: 0 });
  });

  it("with the words of the store that look like an unknown word, finds through a typo", async () => {
    const index = measureIndex(units);
    const lexicon = {
      similar: async (words: readonly string[]) =>
        new Map(words.includes("comrpessore") ? [["comrpessore", ["compressore"]]] : []),
    };
    // The typo is the only full word: without the lexicon nothing is found.
    const plain = await measureKeywordSearch(index)("il comrpessore");
    const fuzzy = await measureFuzzyKeywordSearch(index, lexicon)("il comrpessore");
    expect(plain.hits).toEqual([]);
    expect(fuzzy.hits.length).toBeGreaterThan(0);
    expect(index.units.get(fuzzy.hits[0]!.key)!.text.toLowerCase()).toContain("compressor");
  });

  it("puts after the others a place that a fact key marks as superseded", async () => {
    const old = units.find((unit) => unit.text.includes("passano da 6,80 a 7,35"))!;
    const few = [
      old,
      ...units.filter((unit) => unit !== old && unit.text.includes("barre di ottone")).slice(0, 8),
    ];
    const question = "prezzo delle barre di ottone dal 1° ottobre";
    const plain = (await measureKeywordSearch(measureIndex(few))(question)).hits;
    expect(plain[0]!.key).toBe(old.key);
    const marked = measureKeywordSearch(
      measureIndex(few, {
        factKeys: [
          { unit: old.key, text: "prezzo delle barre 7,35 dal 1° ottobre", superseded: true },
        ],
      }),
    );
    const hits = (await marked(question)).hits;
    expect(hits.at(-1)!.key).toBe(old.key);
    expect(hits.length).toBe(plain.length);
  });
});

describe("who may read what", () => {
  it("gives a person the common places and the chats she reads, never another's private chat", () => {
    const privateOfDario = "chat:camuna-preventivo";
    const sharedWithElena = "chat:ottone-trattativa-novembre";
    const sources = (person: Parameters<typeof measureReadable>[1]) =>
      new Set(measureReadable(units, person).map((unit) => unit.ref.source));
    expect(sources("dario").has(privateOfDario)).toBe(true);
    expect(sources("sara").has(privateOfDario)).toBe(false);
    expect(sources("elena").has(sharedWithElena)).toBe(true);
    expect(sources("sara").has(sharedWithElena)).toBe(false);
    // Sheets and common notes are everybody's; the memory of a chat follows the chat.
    expect(sources("sara").has("foglio:fornitori/metalli-brennero.md")).toBe(true);
    expect(sources("sara").has("appunti:chat/ottone-trattativa-novembre/memoria-chat.md")).toBe(
      false,
    );
    expect(sources("elena").has("appunti:chat/ottone-trattativa-novembre/memoria-chat.md")).toBe(
      true,
    );
  });

  it("so a search for a person cannot return what she may not read", async () => {
    const forSara = measureKeywordSearch(measureIndex(measureReadable(units, "sara")));
    const hits = (await forSara("offerta di Trafilerie Camuna barre di ottone")).hits;
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((hit) => hit.ref.source === "chat:camuna-preventivo")).toBe(false);
  });
});

describe("fingerprints, fusion and reordering (prepared, run with the fake fingerprint)", () => {
  it("computes a fingerprint once per piece and reads it back from the file afterwards", async () => {
    const directory = await mkdtemp(join(tmpdir(), "koala-misura-prova-"));
    out.push(directory);
    const model = koalaFakeFingerprintModel("http://127.0.0.1:9/v1");
    const index = measureIndex(units.slice(0, 80));
    const first = await measureFingerprints(model, directory);
    await first.ofChunks(index.list);
    expect(first.calls()).toBe(Math.ceil(new Set(index.list.map((chunk) => chunk.text)).size / 32));
    const again = await measureFingerprints(model, directory);
    const vectors = await again.ofChunks(index.list);
    expect(again.calls()).toBe(0);
    expect(vectors.size).toBe(index.list.length);
    const lines = (await readFile(join(directory, "impronte-koala-impronta-finta.jsonl"), "utf8"))
      .trim()
      .split("\n");
    expect(lines.length).toBe(new Set(index.list.map((chunk) => chunk.text)).size);
  });

  it("joins the two lists by ranks and by weights, and counts the model calls", async () => {
    const directory = await mkdtemp(join(tmpdir(), "koala-misura-prova-"));
    out.push(directory);
    const index = measureIndex(units);
    const words = measureKeywordSearch(index);
    const meaning = await measureMeaningSearch(
      index,
      await measureFingerprints(koalaFakeFingerprintModel("http://127.0.0.1:9/v1"), directory),
    );
    const question = "Quanto costa il tagliando completo del compressore?";
    const byRanks = await measureRankFusion(words, meaning)(question);
    const byWeights = await measureWeightedFusion(words, meaning)(question);
    expect(byRanks.hits.length).toBe(20);
    expect(byRanks.modelCalls).toBe(1);
    const both = new Set(
      [...(await words(question)).hits, ...(await meaning(question)).hits].map((hit) => hit.key),
    );
    for (const hit of [...byRanks.hits, ...byWeights.hits]) expect(both.has(hit.key)).toBe(true);
    // All the weight on the words: the words' own order.
    const onlyWords = await measureWeightedFusion(words, meaning, 1)(question);
    expect(onlyWords.hits[0]!.key).toBe((await words(question)).hits[0]!.key);
  });

  it("reorders the first places with a second model, when one is given", async () => {
    const index = measureIndex(units);
    const words = measureKeywordSearch(index);
    const reversed = measureReranked(words, index, {
      model: "finto",
      scores: async (_question, texts) => texts.map((_text, position) => position),
    });
    const before = (await words("prezzo delle barre di ottone")).hits;
    const after = await reversed("prezzo delle barre di ottone");
    expect(after.hits[0]!.key).toBe(before.at(-1)!.key);
    expect(after.modelCalls).toBe(1);
  });

  it("accepts only a local address for a real model, and checks a model before measuring", async () => {
    for (const url of [
      "http://127.0.0.1:8080",
      "http://localhost:8080",
      "http://impronte:80",
      "http://10.0.0.5:8080",
    ])
      expect(measureIsLocalAddress(url)).toBe(true);
    for (const url of ["https://api.example.com/v1", "http://8.8.8.8:80", "non un indirizzo"])
      expect(measureIsLocalAddress(url)).toBe(false);
    expect(() =>
      measureLocalFingerprintModel({ url: "https://api.example.com", model: "x", style: "tei" }),
    ).toThrow("locale");
    // The fake fingerprint gives the same vector alone and in a block.
    expect(
      await measureFingerprintCoherence(koalaFakeFingerprintModel("http://127.0.0.1:9/v1")),
    ).toBeCloseTo(1);
    // An engine that mixes the texts of a block is refused.
    const broken = {
      ...koalaFakeFingerprintModel("http://127.0.0.1:9/v1"),
      model: "rotto",
      fingerprint: async (texts: readonly string[]) =>
        texts.map((_text, position) => (texts.length > 1 ? [position, 1, 0] : [0, 0, 1])),
    };
    await expect(measureFingerprintCoherence(broken)).rejects.toThrow("impronte diverse");
    // Weights reduced to 8 bits round a little differently inside a block: accepted, and said.
    const rounded = {
      ...koalaFakeFingerprintModel("http://127.0.0.1:9/v1"),
      model: "otto bit",
      fingerprint: async (texts: readonly string[]) =>
        texts.map(() => (texts.length > 1 ? [1, 0.1, 0] : [1, 0, 0])),
    };
    const cosine = await measureFingerprintCoherence(rounded);
    expect(cosine).toBeGreaterThan(MEASURE_COHERENCE_MIN);
    expect(cosine).toBeLessThan(0.999);
  });
});

describe("the agent that searches (prepared, run with a script)", () => {
  const index = measureIndex(units);
  const tool = measureMemoryTool(index, measureKeywordSearch(index));

  it("answers only with sources it has opened", async () => {
    const liar: MeasureAgentModel = {
      name: "bugiardo",
      next: async (_question, turns) =>
        turns.length === 0
          ? { fa: "apri", fonte: units[0]!.key }
          : { fa: "rispondi", risposta: "", fonti: [units[0]!.key, units[1]!.key] },
    };
    const answer = await measureAgentSearch(tool, index, liar)("una domanda");
    expect(answer.hits.map((hit) => hit.key)).toEqual([units[0]!.key]);
    expect(answer.modelCalls).toBe(2);
  });

  it("stops after its steps, and the scripted stand-ins run the whole loop", async () => {
    const endless: MeasureAgentModel = {
      name: "senza fine",
      next: async () => ({ fa: "cerca", domanda: "ottone" }),
    };
    expect(await measureAgentSearch(tool, index, endless, 3)("x")).toEqual({
      hits: [],
      confidence: 0,
      modelCalls: 3,
    });
    const one = await measureAgentSearch(
      tool,
      index,
      measureScriptedAgent(),
    )("tagliando del compressore");
    expect(one.hits.length).toBe(3);
    const book = await measureAgentSearch(
      tool,
      index,
      measureScriptedAgent({ book: true }),
    )("Qual è la pressione massima di esercizio della valvola V12?");
    // It read the index first, and opened a sheet because of it.
    expect(book.hits[0]!.ref.source.startsWith("foglio:")).toBe(true);
    expect(book.modelCalls).toBeGreaterThan(one.modelCalls);
  });

  it("filters the tool's search by store and by day", async () => {
    const sheets = await tool.cerca({
      domanda: "prezzo delle barre di ottone",
      deposito: "foglio",
    });
    expect(sheets.length).toBeGreaterThan(0);
    expect(sheets.every((hit) => hit.deposito === "foglio")).toBe(true);
    const late = await tool.cerca({ domanda: "prezzo delle barre di ottone", dal: "2026-11-01" });
    expect(late.every((hit) => hit.giorno !== null && hit.giorno >= "2026-11-01")).toBe(true);
    expect((await tool.indice()).length).toBe(40);
  });
});

describe("the count", () => {
  const fixed =
    (
      places: Record<string, MeasureRecord["evidence"]["citations"]>,
      confidence: Record<string, number> = {},
    ): MeasureSearch =>
    async (question) => {
      const id = questions.find((item) => item.question === question)!.id;
      const refs = places[id] ?? [];
      return {
        hits: refs.map((ref, position) => ({
          key: measureRefKey(ref),
          ref,
          score: 1 / (position + 1),
        })),
        confidence: confidence[id] ?? (refs.length ? 1 : 0),
        modelCalls: 0,
      };
    };
  const other = units[5]!.ref;

  it("counts the right source at the first place, in the first five and in the first twenty", async () => {
    const set = [byId("e01"), byId("e02"), byId("e03"), byId("s01")];
    const records = await runMeasureArm(
      {
        name: "finto",
        counts: true,
        search: fixed({
          e01: [byId("e01").expected.citations[0]!],
          e02: [other, other, byId("e02").expected.citations[0]!],
          e03: [...new Array(8).fill(other), byId("e03").expected.citations[0]!],
        }),
      },
      set,
    );
    const score = scoreMeasure(set, records, 0);
    expect(score.byType.esatta).toMatchObject({
      questions: 3,
      first: 1 / 3,
      top5: 2 / 3,
      top20: 1,
    });
    expect(score.unanswerable).toEqual({ questions: 1, silent: 1 });
    expect(records[0]!.citations.length).toBe(1);
    expect(records[2]!.evidence.citations.length).toBe(9);
  });

  it("counts a place that says an older value when it comes before the right one", async () => {
    const question = byId("t01");
    const records = await runMeasureArm(
      {
        name: "finto",
        counts: true,
        search: fixed({ t01: [question.expected.superseded[0]!, question.expected.citations[0]!] }),
      },
      [question],
    );
    expect(scoreMeasure([question], records, 0).byType.tempo).toMatchObject({
      first: 0,
      top5: 1,
      supersededFirst: 1,
    });
  });

  it("chooses the threshold of silence on the open questions only", async () => {
    const open = questions.filter((question) => !question.holdout);
    const strength = Object.fromEntries(
      questions.map((question) => [
        question.id,
        question.type === "senza" ? 0.2 : question.holdout ? 0.1 : 0.8,
      ]),
    );
    const places = Object.fromEntries(questions.map((question) => [question.id, [other]]));
    const records = await runMeasureArm(
      { name: "finto", counts: true, search: fixed(places, strength) },
      questions,
    );
    const threshold = measureThreshold(questions, records);
    expect(threshold).toBeGreaterThan(0.2);
    expect(threshold).toBeLessThan(0.8);
    const report = measureArmReport(questions, records, true);
    expect(report.aperte.unanswerable.silent).toBe(1);
    expect(report.aperte.all.wronglySilent).toBe(0);
    // The kept-apart questions did not move the threshold: there they are all wrongly silent.
    expect(report.tenuteFuori!.all.wronglySilent).toBe(1);
    expect(
      measureArmReport(
        open,
        records.filter((record) => !record.holdout),
        true,
      ).tenuteFuori,
    ).toBeNull();
  });

  it("counts a group of arms as the person who looks in the right box", async () => {
    const question = byId("e01");
    const right = question.expected.citations[0]!;
    const a = await runMeasureArm(
      { name: "a", counts: true, search: fixed({ e01: [other, right] }) },
      [question],
    );
    const b = await runMeasureArm({ name: "b", counts: true, search: fixed({ e01: [right] }) }, [
      question,
    ]);
    const best = measureBestOfGroup([question], [a, b], "insieme");
    expect(best[0]!.mode).toBe("insieme");
    expect(measureFirstRank(best[0]!.evidence.citations, question.expected.citations)).toBe(1);
    // Nobody has the right source: the box that returned something counts, not the empty one.
    const empty = await runMeasureArm({ name: "c", counts: true, search: fixed({}) }, [question]);
    const wrong = await runMeasureArm(
      { name: "d", counts: true, search: fixed({ e01: [other] }) },
      [question],
    );
    expect(
      measureBestOfGroup([question], [empty, wrong], "insieme")[0]!.evidence.citations,
    ).toEqual([other]);
  });

  it("types a question in a hurry, always in the same way, and picks the one word by rule", () => {
    const question = "Quanto costa il tagliando completo del compressore?";
    expect(measureTypo(question)).toBe("Quanto costa il talgiando comple del compressore?");
    expect(measureTypo(question)).toBe(measureTypo(question));
    expect(measureOneWord(question)).toBe("compressore");
    expect(measureOneWord("Qual è il prezzo del bronzo?")).toBe("prezzo");
  });
});

describe("parte 2: pieces of chats and sheets, prefixes, recency", () => {
  it("has a choice written for every model, made of the ways that were tried", () => {
    expect(MEASURE_CHOICES).not.toBeNull();
    expect(Object.keys(MEASURE_CHOICES!.models).sort()).toEqual(
      MEASURE_MODELS.map((model) => model.key).sort(),
    );
    for (const choice of Object.values(MEASURE_CHOICES!.models)) {
      expect(choice.fusion === "ranghi" || MEASURE_WEIGHTS.includes(choice.fusion as 0.3)).toBe(
        true,
      );
      expect(choice.recency === 0 || MEASURE_RECENCY.includes(choice.recency as 0.1)).toBe(true);
    }
  });

  const chatOf = (source: string) =>
    units
      .filter((unit) => unit.ref.source === source)
      .sort((a, b) => Number(a.ref.locator.slice(1)) - Number(b.ref.locator.slice(1)));

  it("indexes a message alone, with its question or answer, or with its neighbours", () => {
    const chat = chatOf("chat:alluminio-sestante");
    const price = chat.find((unit) => unit.text === "Prezzo?")!;
    const answer = chat[chat.indexOf(price) + 1]!;
    const textOf = (pieces: "singolo" | "coppia" | "finestra", key: string) =>
      measureIndex(units, { chat: pieces })
        .list.filter((chunk) => chunk.unit === key)
        .map((chunk) => chunk.text)
        .join("\n");
    expect(textOf("singolo", price.key)).toBe("Prezzo?");
    // The person's question goes with the agent's answer, and the answer with the question.
    expect(textOf("coppia", price.key)).toBe(`Prezzo?\n${answer.text}`);
    expect(textOf("coppia", answer.key)).toBe(`Prezzo?\n${answer.text}`);
    expect(textOf("finestra", price.key)).toBe(
      `${chat[chat.indexOf(price) - 1]!.text}\nPrezzo?\n${answer.text}`,
    );
    // Whatever the text that stands for it, the place returned is the message itself.
    expect(measureIndex(units, { chat: "finestra" }).units.get(price.key)!.text).toBe("Prezzo?");
  });

  it("cuts a sheet at its headings, each piece under the sheet's title", () => {
    const sheet = units.find((unit) =>
      unit.key.startsWith("foglio:fornitori/metalli-brennero.md"),
    )!;
    const pieces = measureIndex(units, { sheets: "titoli" }).list.filter(
      (chunk) => chunk.unit === sheet.key,
    );
    expect(pieces.length).toBe(5);
    expect(
      pieces[0]!.text.startsWith("Metalli Brennero\nIl fornitore delle barre di ottone."),
    ).toBe(true);
    for (const piece of pieces.slice(1)) expect(piece.text).toMatch(/^Metalli Brennero\n## /);
  });

  it("puts «query: » in front of a question and «passage: » in front of a text, as e5 wants", async () => {
    const directory = await mkdtemp(join(tmpdir(), "koala-misura-prova-"));
    out.push(directory);
    const seen: string[] = [];
    const spy = {
      ...koalaFakeFingerprintModel("http://127.0.0.1:9/v1"),
      model: "spia",
      fingerprint: async (texts: readonly string[]) => {
        seen.push(...texts);
        return texts.map(() => [1, 0, 0]);
      },
    };
    const e5 = MEASURE_MODELS.find((model) => model.key === "e5-base")!;
    expect([e5.queryPrefix, e5.passagePrefix]).toEqual(["query: ", "passage: "]);
    const fingerprints = await measureFingerprints(spy, directory, {
      query: e5.queryPrefix,
      passage: e5.passagePrefix,
    });
    const index = measureIndex(units.slice(0, 20));
    await (await measureMeaningSearch(index, fingerprints))("Quanto costa l'ottone?");
    expect(seen.filter((text) => text.startsWith("query: "))).toEqual([
      "query: Quanto costa l'ottone?",
    ]);
    expect(seen.filter((text) => text.startsWith("passage: ")).length).toBe(seen.length - 1);
    // The two granite models take the text as it is.
    for (const model of MEASURE_MODELS.filter((item) => item.key.startsWith("granite")))
      expect([model.queryPrefix, model.passagePrefix]).toEqual([undefined, undefined]);
  });

  it("saves a question's fingerprint, and a model that is off can answer only from what was saved", async () => {
    const directory = await mkdtemp(join(tmpdir(), "koala-misura-prova-"));
    out.push(directory);
    const live = await measureFingerprints(
      koalaFakeFingerprintModel("http://127.0.0.1:9/v1"),
      directory,
    );
    const first = await live.ofQuestion("una domanda salvata");
    const off = await measureFingerprints(
      measureSavedFingerprintModel("koala-impronta-finta"),
      directory,
    );
    expect(await off.ofQuestion("una domanda salvata")).toEqual(first);
    expect(off.calls()).toBe(1);
    await expect(off.ofQuestion("una domanda mai vista")).rejects.toThrow(
      "non sono fra quelle salvate",
    );
  });

  it("with recency, among the places found the newer one comes first; practice memory counts as today", async () => {
    const index = measureIndex(units);
    const old = units.find((unit) => unit.text.includes("passano da 6,80 a 7,35"))!;
    const recent = units.find((unit) =>
      unit.text.startsWith("Aggiornato. Dal 3 novembre il prezzo"),
    )!;
    const fact = units.find((unit) => unit.ref.source === "fatto:f-prezzo")!;
    const fixed: MeasureSearch = async () => ({
      hits: [old, recent, fact].map((unit, position) => ({
        key: unit.key,
        ref: unit.ref,
        score: 3 - position,
      })),
      confidence: 1,
      modelCalls: 0,
    });
    expect((await measureWithRecency(fixed, index, 0)("x")).hits[0]!.key).toBe(old.key);
    const mixed = (await measureWithRecency(fixed, index, 0.9)("x")).hits.map((hit) => hit.key);
    expect(mixed.indexOf(old.key)).toBe(2);
    expect(mixed[0]).toBe(fact.key);
  });
});
