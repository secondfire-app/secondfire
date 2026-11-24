import type { MeasureSourceUnit } from "../case/index.js";
import { measureSources } from "../case/index.js";
import type { MeasureBlindDraft } from "./cieche.js";
import { CIECHE } from "./cieche.js";
import { CIECHE_2 } from "./cieche-2.js";
import { DIVERSE, ESATTE } from "./esatte-diverse.js";
import { TEMPO_NUOVE } from "./tempo-nuove.js";
import type { MeasureQuestion, MeasureQuestionDraft, MeasureQuestionType } from "./types.js";
import { SENZA, TEMPO, VAGHE } from "./vaghe-tempo-senza.js";

export * from "./types.js";

const DRAFTS: Record<MeasureQuestionType, readonly MeasureQuestionDraft[]> = {
  esatta: ESATTE,
  diversa: DIVERSE,
  vaga: VAGHE,
  tempo: TEMPO,
  senza: SENZA,
};

/**
 * How many questions of each type are kept apart: 30% of each, 45 in all. Which ones is
 * decided by a shuffle with a fixed seed, written before any search ran: nobody picked them.
 */
export const MEASURE_HOLDOUT: Record<MeasureQuestionType, number> = {
  esatta: 9,
  diversa: 12,
  vaga: 8,
  tempo: 7,
  senza: 9,
};
const HOLDOUT_SEED = "tenute-fuori-20261122";

function seedOf(text: string) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return hash >>> 0;
}
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
/** The ids kept apart for a type: a Fisher-Yates shuffle, then the first ones. */
function heldOut(type: MeasureQuestionType): Set<string> {
  const ids = DRAFTS[type].map((draft) => draft.id);
  const next = random(seedOf(`${HOLDOUT_SEED}:${type}`));
  for (let index = ids.length - 1; index > 0; index--) {
    const other = Math.floor(next() * (index + 1));
    [ids[index], ids[other]] = [ids[other]!, ids[index]!];
  }
  return new Set(ids.slice(0, MEASURE_HOLDOUT[type]));
}

/** A label, or «~opening words» for the one place whose text begins with them. */
export function measureResolveLabel(
  label: string,
  sources: ReturnType<typeof measureSources>,
): MeasureSourceUnit {
  if (!label.startsWith("~")) {
    const unit = sources.byLabel.get(label);
    if (!unit) throw new Error(`Etichetta sconosciuta: ${label}`);
    return unit;
  }
  const found = sources.units.filter((unit) => unit.text.startsWith(label.slice(1)));
  if (found.length !== 1)
    throw new Error(`«${label}» indica ${found.length} posti: deve indicarne uno solo`);
  return found[0]!;
}

/** The 150 questions, with their labels turned into the places of the case. */
export function measureQuestions(sources = measureSources()): MeasureQuestion[] {
  return (Object.keys(DRAFTS) as MeasureQuestionType[]).flatMap((type) => {
    const apart = heldOut(type);
    return DRAFTS[type].map((draft) => ({
      id: draft.id,
      type,
      question: draft.question,
      holdout: apart.has(draft.id),
      expected: {
        answerIncludes: draft.answerIncludes,
        citations: draft.sources.map((label) => measureResolveLabel(label, sources).ref),
        superseded: draft.superseded.map((label) => measureResolveLabel(label, sources).ref),
      },
      labels: { sources: draft.sources, superseded: draft.superseded },
    }));
  });
}

/**
 * The thirty new questions about time (23/11/2026). They stay out of the 150 and of their
 * shuffle: the old numbers do not move. None is kept apart: they are the measure of one change.
 */
export function measureNewTimeQuestions(sources = measureSources()): MeasureQuestion[] {
  return TEMPO_NUOVE.map((draft) => ({
    id: draft.id,
    type: "tempo" as const,
    question: draft.question,
    holdout: false,
    expected: {
      answerIncludes: draft.answerIncludes,
      citations: draft.sources.map((label) => measureResolveLabel(label, sources).ref),
      superseded: draft.superseded.map((label) => measureResolveLabel(label, sources).ref),
    },
    labels: { sources: draft.sources, superseded: draft.superseded },
  }));
}

/** The blind questions, each with the type its writer gave it. Asked once. */
function blind(
  drafts: readonly MeasureBlindDraft[],
  sources: ReturnType<typeof measureSources>,
): MeasureQuestion[] {
  return drafts.map((draft) => ({
    id: draft.id,
    type: draft.type,
    question: draft.question,
    holdout: true,
    expected: {
      answerIncludes: draft.answerIncludes,
      citations: draft.sources.map((label) => measureResolveLabel(label, sources).ref),
      superseded: draft.superseded.map((label) => measureResolveLabel(label, sources).ref),
    },
    labels: { sources: draft.sources, superseded: draft.superseded },
  }));
}

/** The first blind set (cieche.ts): the proof of the agent without a check, now a control. */
export function measureBlindQuestions(sources = measureSources()): MeasureQuestion[] {
  return blind(CIECHE, sources);
}

/** The second blind set (cieche-2.ts): the proof of the written answer with its check. */
export function measureSecondBlindQuestions(sources = measureSources()): MeasureQuestion[] {
  return blind(CIECHE_2, sources);
}
