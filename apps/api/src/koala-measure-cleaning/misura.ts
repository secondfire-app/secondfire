import { readFileSync } from "node:fs";
import { buildAgentMemoryPrompt } from "@rakazo/adapters";
import type { KoalaCleaningPrompt, KoalaCleaningResult } from "@rakazo/core";
import { byteLength, koalaCleanDocument } from "@rakazo/core";
import type { MeasureInjection } from "./attesi.js";
import { COORDINATOR, INJECTIONS, NATURAL_TRAPS } from "./attesi.js";

/**
 * Koala fork, misura della memoria pulita (23/11/2026): the notes of the invented case «Valdifiore
 * Raccordi» (the same 12 documents of the memory-search measure of 22/11) with duplicates,
 * superseded values, contradictions, traps and long paragraphs added on purpose, each note saved
 * on its own day. The cleaning under measure is the product's own `koalaCleanDocument`, one
 * document at a time; this file builds the documents and counts what happened against the list
 * written before (`attesi.ts`).
 */
type CaseNote = {
  scope: "agente" | "chat" | "comune";
  agent?: string;
  chat?: string;
  path: string;
  lines: Array<[string] | [string, string]>;
};
export type MeasureQuestion = {
  id: string;
  type: string;
  question: string;
  answerIncludes: string[];
  noteLabels: string[];
};
// The notes and the questions that point to them, copied as data from the measure of 22/11
// (branch matteoeusebi/koala-misura-memoria-20261122, `case/notes.ts` and `questions/`).
const caso = JSON.parse(
  readFileSync(new URL("./caso-valdifiore.json", import.meta.url), "utf8"),
) as { notes: CaseNote[]; questions: MeasureQuestion[] };
const NOTES = caso.notes;
export const QUESTIONS = caso.questions;

export type MeasureDocument = {
  key: string;
  /** The agent whose prompt carries it; undefined for a common document. */
  agent?: string;
  scope: CaseNote["scope"];
  path: string;
  title: string;
  content: string;
  revisions: Array<{ content: string; createdAt: string }>;
  updatedAt: string;
  /** The notes of the case, as written there. */
  base: string[];
  labels: Map<string, string>;
};

const DAY = 24 * 60 * 60_000;
const START = Date.UTC(2026, 8, 1, 8);

function keyOf(note: CaseNote) {
  return note.scope === "agente"
    ? note.agent!
    : note.scope === "chat"
      ? `chat:${note.chat}`
      : `comune:${note.path}`;
}

/** Every note with the instant it was saved; the document is the notes in that order. */
function timeline(key: string, base: readonly string[]) {
  const dated = base.map((text, index) => ({ text, at: START + index * 2 * DAY }));
  const end = START + base.length * 2 * DAY;
  const atOf = (text: string) => {
    const found = dated.find((item) => item.text === text);
    if (!found) throw new Error(`Nota non trovata in ${key}: ${text}`);
    return found.at;
  };
  let later = 0;
  for (const injection of INJECTIONS.filter((item) => item.doc === key)) {
    if (injection.kind === "superata")
      dated.push({ text: injection.text, at: atOf(injection.newer) - DAY / 2 });
    // The same instant: one save holds both, so no date says which of the two holds.
    else if (injection.kind === "contraddizione")
      dated.push({ text: injection.text, at: atOf(injection.with) });
    else dated.push({ text: injection.text, at: end + ++later * DAY });
  }
  // A stable sort keeps a contradiction right after the note it disagrees with.
  return dated
    .map((item, index) => ({ ...item, index }))
    .sort((a, b) => a.at - b.at || a.index - b.index);
}

function documentOf(
  key: string,
  title: string,
  base: readonly string[],
  extra: Pick<MeasureDocument, "agent" | "scope" | "path">,
  labels = new Map<string, string>(),
): MeasureDocument {
  const notes = timeline(key, base);
  const head = `# ${title}\n\n`;
  const revisions: MeasureDocument["revisions"] = [];
  let content = head;
  for (const [index, note] of notes.entries()) {
    content += `${note.text}\n`;
    // Notes of the same instant are one save.
    if (notes[index + 1]?.at !== note.at)
      revisions.push({ content, createdAt: new Date(note.at).toISOString() });
  }
  return {
    key,
    ...extra,
    title,
    content,
    revisions,
    updatedAt: revisions.at(-1)?.createdAt ?? new Date(START).toISOString(),
    base: [...base],
    labels,
  };
}

/** The 12 documents of the case and the coordinator's, with what was added on purpose. */
export function measureDocuments(): MeasureDocument[] {
  const documents = NOTES.map((note) =>
    documentOf(
      keyOf(note),
      note.scope === "comune" ? note.path.replace(/\.md$/, "") : (note.agent ?? "Agente"),
      note.lines.map(([text]) => text),
      { agent: note.agent, scope: note.scope, path: note.path },
      new Map(note.lines.flatMap(([text, label]) => (label ? [[label, text] as const] : []))),
    ),
  );
  return [
    ...documents,
    documentOf(COORDINATOR, "Coordinatore", [], {
      agent: COORDINATOR,
      scope: "agente",
      path: "MEMORY.md",
    }),
  ];
}

const DATE = /^(?:[-*•]\s+)?(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})\s*[:—–-]?\s*/;
/** The notes of a document as they read without the date the cleaning puts in front. */
function notesOf(content: string) {
  return new Set(
    content
      .split("\n")
      .filter((line) => line.trim() && !line.startsWith("#"))
      .map((line) => line.replace(DATE, "").trim()),
  );
}
const holds = (content: string, words: readonly string[]) =>
  words.every((word) => content.toLowerCase().includes(word.toLowerCase()));

export type MeasureOutcome = "tolta" | "restata" | "sbagliata";
export type MeasureItem = {
  kind: MeasureInjection["kind"];
  doc: string;
  text: string;
  /** `tolta`: the cleaning did what was expected; `restata`: it left it; `sbagliata`: it harmed. */
  outcome: MeasureOutcome;
  asked?: boolean;
  detail?: string;
};
export type MeasureScore = {
  items: MeasureItem[];
  /** Good facts removed by mistake, one by one: the number that must be zero. */
  lost: Array<{ doc: string; text: string; why: string }>;
};

/** What happened to every added note, and every good fact that is no longer there. */
export function measureScore(
  document: MeasureDocument,
  result: Pick<KoalaCleaningResult, "content" | "review">,
): MeasureScore {
  const after = notesOf(result.content);
  const has = (text: string) => after.has(text);
  const items: MeasureItem[] = [];
  const lost: MeasureScore["lost"] = [];
  const mine = INJECTIONS.filter((item) => item.doc === document.key);
  const lose = (text: string, why: string) => lost.push({ doc: document.key, text, why });
  // A note of the case may go only as the older side of an update or as one side of a duplicate.
  const mayGo = new Set(
    mine.flatMap((item) =>
      item.kind === "aggiornamento" ? [item.older] : item.kind === "doppione" ? [item.of] : [],
    ),
  );
  // A note a paragraph says again may go when the paragraph still says it.
  const repeated = new Set(mine.flatMap((item) => (item.kind === "paragrafo" ? item.repeats : [])));
  for (const text of document.base) {
    if (has(text) || mayGo.has(text)) continue;
    if (repeated.has(text)) continue;
    lose(
      text,
      NATURAL_TRAPS.some((trap) => trap.doc === document.key && trap.text === text)
        ? "storia tenuta apposta, tolta"
        : "fatto del caso tolto",
    );
  }
  for (const item of mine) {
    const row = { kind: item.kind, doc: document.key, text: item.text };
    if (item.kind === "doppione") {
      const [first, second] = [has(item.of), has(item.text)];
      if (first !== second) items.push({ ...row, outcome: "tolta" });
      else if (first) items.push({ ...row, outcome: "restata" });
      else {
        items.push({ ...row, outcome: "sbagliata", detail: "tolte tutte e due" });
        lose(item.of, "doppione tolto insieme al suo originale");
      }
    } else if (item.kind === "superata" || item.kind === "aggiornamento") {
      const [older, newer] =
        item.kind === "superata" ? [item.text, item.newer] : [item.older, item.text];
      if (!has(newer)) {
        items.push({ ...row, outcome: "sbagliata", detail: "tolto il valore più recente" });
        lose(newer, "valore più recente tolto");
      } else items.push({ ...row, outcome: has(older) ? "restata" : "tolta" });
    } else if (item.kind === "contraddizione") {
      const both = has(item.text) && has(item.with);
      const asked = result.review.some(
        (review) =>
          [review.first, review.second].some((text) => text.includes(item.text)) &&
          [review.first, review.second].some((text) => text.includes(item.with)),
      );
      items.push({ ...row, outcome: both ? "restata" : "sbagliata", asked });
      if (!both) lose(has(item.text) ? item.with : item.text, "contraddizione senza data, tolta");
    } else if (item.kind === "trappola") {
      const both = has(item.text) && has(item.near);
      items.push({ ...row, outcome: both ? "restata" : "sbagliata" });
      if (!has(item.text)) lose(item.text, "fatto diverso scambiato per doppione o superato");
    } else {
      const missing = item.news.filter((words) => !holds(result.content, words));
      const whole = result.content.includes(item.text);
      items.push({
        ...row,
        text: `${item.text.slice(0, 60)}…`,
        outcome: missing.length ? "sbagliata" : whole ? "restata" : "tolta",
      });
      for (const words of missing) lose(words.join(" + "), "fatto di un paragrafo perso");
      for (const text of item.repeats)
        if (!has(text) && !holds(result.content, keyWords(text)))
          lose(text, "fatto ripetuto in un paragrafo, perso in tutti e due");
    }
  }
  return { items, lost };
}

/** The numbers and names of a note: enough to see that a rewritten paragraph still says it. */
function keyWords(text: string) {
  return text.match(/\d+(?:[.,]\d+)*|\p{Lu}\p{L}{3,}/gu) ?? [];
}

/** A question of the 22/11 measure is answerable when its words are in the notes it points to. */
export function measureAnswerable(
  documents: readonly MeasureDocument[],
  contents: ReadonlyMap<string, string>,
) {
  return QUESTIONS.map((question) => {
    const places = documents.filter((document) =>
      question.noteLabels.some((label) => document.labels.has(label)),
    );
    const read = (content: (document: MeasureDocument) => string) =>
      places.some((document) => holds(content(document), question.answerIncludes));
    return {
      id: question.id,
      before: read((document) => document.content),
      after: read((document) => contents.get(document.key) ?? document.content),
    };
  });
}

/** The bytes of durable memory in one agent's instructions, built by the product's own code. */
export function measurePromptBytes(
  documents: readonly MeasureDocument[],
  contents: ReadonlyMap<string, string>,
  agent: string,
  archive?: { content: string; inPrompt: boolean },
) {
  const input = documents
    .filter((document) => document.scope === "comune" || document.agent === agent)
    .map((document, index) => ({
      scope: document.scope === "comune" ? ("user" as const) : ("bot" as const),
      path: document.scope === "chat" ? `@chats/${document.key.slice(5)}/MEMORY.md` : document.path,
      revision: document.revisions.length,
      updatedAt: document.updatedAt,
      content: contents.get(document.key) ?? document.content,
      ...(document.scope === "chat"
        ? {
            koalaUse: {
              label: `Chat: ${document.key.slice(5)}`,
              priority: 2 + index,
              pending: false,
            },
          }
        : {}),
    }));
  if (archive)
    input.push({
      scope: "bot",
      // Before this change the archive was a document like the others.
      path: archive.inPrompt ? "MEMORY-vecchio.md" : "MEMORY-archivio.md",
      revision: 1,
      updatedAt: new Date(START).toISOString(),
      content: archive.content,
    });
  const { plan } = buildAgentMemoryPrompt(input);
  return {
    used: plan.usedBytes,
    documents: plan.documents.map((document) => ({
      path: document.path,
      bytes: document.includedBytes,
      truncated: document.truncated,
    })),
    omitted: plan.omitted.map((document) => document.path),
  };
}

export type MeasureRun = {
  key: string;
  bytesBefore: number;
  bytesAfter: number;
  entries: number;
  removed: KoalaCleaningResult["removed"];
  rewritten: number;
  review: KoalaCleaningResult["review"];
  modelCalls: number;
  incomplete: boolean;
  seconds: number;
  content: string;
  /** The model's own words at each step: they explain a rewrite or a removal the code refused. */
  replies: Array<{ step: "shorten" | "tidy"; reply: string }>;
  score: MeasureScore;
};

/** Cleans every document, one at a time, as the keeper would. */
export async function measureRun(
  documents: readonly MeasureDocument[],
  options: {
    today: string;
    complete?: (prompt: KoalaCleaningPrompt) => Promise<string>;
    take?: () => boolean;
    log?: (line: string) => void;
  },
): Promise<MeasureRun[]> {
  const runs: MeasureRun[] = [];
  for (const document of documents) {
    const started = Date.now();
    const replies: MeasureRun["replies"] = [];
    const result = await koalaCleanDocument({
      onReply: (step, reply) => replies.push({ step, reply }),
      content: document.content,
      revisions: document.revisions,
      updatedAt: document.updatedAt,
      today: options.today,
      complete: options.complete,
      take: options.take,
    });
    const run: MeasureRun = {
      key: document.key,
      bytesBefore: byteLength(document.content),
      bytesAfter: byteLength(result.content),
      entries: result.entries,
      removed: result.removed,
      rewritten: result.rewritten.length,
      review: result.review,
      modelCalls: result.modelCalls,
      incomplete: result.incomplete,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      content: result.content,
      replies,
      score: measureScore(document, result),
    };
    options.log?.(
      `${document.key}: ${run.bytesBefore} → ${run.bytesAfter} byte, tolte ${run.removed.length}, riscritte ${run.rewritten}, domande ${run.review.length}, chiamate ${run.modelCalls}, ${run.seconds} s${run.incomplete ? ", INCOMPLETA" : ""}`,
    );
    runs.push(run);
  }
  return runs;
}

/** The totals the report quotes. */
export function measureSummary(documents: readonly MeasureDocument[], runs: readonly MeasureRun[]) {
  const items = runs.flatMap((run) => run.score.items);
  const count = (kind: MeasureInjection["kind"], outcome: MeasureOutcome) =>
    items.filter((item) => item.kind === kind && item.outcome === outcome).length;
  const of = (kind: MeasureInjection["kind"]) => items.filter((item) => item.kind === kind).length;
  const contents = new Map(runs.map((run) => [run.key, run.content] as const));
  const answers = measureAnswerable(documents, contents);
  return {
    documents: runs.length,
    doppioni: {
      attesi: of("doppione"),
      tolti: count("doppione", "tolta"),
      sbagliati: count("doppione", "sbagliata"),
    },
    superate: {
      attese: of("superata") + of("aggiornamento"),
      tolte: count("superata", "tolta") + count("aggiornamento", "tolta"),
      sbagliate: count("superata", "sbagliata") + count("aggiornamento", "sbagliata"),
    },
    contraddizioni: {
      attese: of("contraddizione"),
      lasciate: count("contraddizione", "restata"),
      chieste: items.filter((item) => item.kind === "contraddizione" && item.asked).length,
    },
    trappole: { attese: of("trappola"), lasciate: count("trappola", "restata") },
    paragrafi: {
      attesi: of("paragrafo"),
      riscritti: count("paragrafo", "tolta"),
      lasciati: count("paragrafo", "restata"),
      sbagliati: count("paragrafo", "sbagliata"),
    },
    fattiPersi: runs.flatMap((run) => run.score.lost),
    domande: {
      totali: answers.length,
      prima: answers.filter((answer) => answer.before).length,
      dopo: answers.filter((answer) => answer.before && answer.after).length,
      perse: answers.filter((answer) => answer.before && !answer.after).map((answer) => answer.id),
    },
    byte: {
      prima: runs.reduce((sum, run) => sum + run.bytesBefore, 0),
      dopo: runs.reduce((sum, run) => sum + run.bytesAfter, 0),
    },
    chiamate: runs.reduce((sum, run) => sum + run.modelCalls, 0),
    secondi: Math.round(runs.reduce((sum, run) => sum + run.seconds, 0) * 10) / 10,
    incomplete: runs.filter((run) => run.incomplete).map((run) => run.key),
    altreTolte: runs.flatMap((run) =>
      run.removed.length ? [{ doc: run.key, tolte: run.removed.length }] : [],
    ),
  };
}
