import type { KoalaFingerprintModel } from "@rakazo/adapters";
import type { MeasureUnit } from "./corpus.js";
import type { MeasureArm } from "./engine.js";
import { measureFingerprints } from "./fingerprints.js";
import type { MeasureChatPieces, MeasureSheetPieces } from "./pieces.js";
import { MEASURE_CHAT_PIECES, MEASURE_SHEET_PIECES } from "./pieces.js";
import type { MeasureQuestion } from "./questions/index.js";
import type { MeasureRecord } from "./score.js";
import { scoreMeasure } from "./score.js";
import type { MeasureSearch } from "./search.js";
import {
  measureIndex,
  measureKeywordSearch,
  measureMeaningSearch,
  measureRankFusion,
  measureWeightedFusion,
  measureWithRecency,
} from "./search.js";

/**
 * Koala fork, misura della memoria, parte 2: search by meaning with real models, served on the
 * test server and reached through a tunnel. Two steps:
 *
 * - `--esplora` tries the ways of cutting the texts, of joining words and meaning, and of
 *   weighing recency, on the open questions only, for the one model that is running;
 * - the last run asks every question, the kept-apart ones too, with the choices written in
 *   `MEASURE_CHOICES` below, reading all fingerprints from what the earlier runs saved.
 */
export type MeasureModel = {
  /** Short name: of the saved file and of the container. */
  key: string;
  model: string;
  /** What the model wants in front of a question and of a text. */
  queryPrefix?: string;
  passagePrefix?: string;
};

export const MEASURE_MODELS: readonly MeasureModel[] = [
  {
    key: "e5-base",
    model: "intfloat/multilingual-e5-base",
    // The model card: without these two the quality drops, silently.
    queryPrefix: "query: ",
    passagePrefix: "passage: ",
  },
  { key: "granite-97m", model: "ibm-granite/granite-embedding-97m-multilingual-r2" },
  { key: "granite-311m", model: "ibm-granite/granite-embedding-311m-multilingual-r2" },
  // The same two models with the weights reduced to 8 bits. The program has no switch for
  // them: each is a folder on the server holding the publisher's own reduced file as
  // `onnx/model.onnx` (`model_qint8_avx512_vnni.onnx`, `model_quint8_avx2.onnx`).
  {
    key: "e5-base-8bit",
    model: "/data/e5-base-8bit",
    queryPrefix: "query: ",
    passagePrefix: "passage: ",
  },
  { key: "granite-311m-8bit", model: "/data/granite-311m-8bit" },
];

export type MeasurePieces = { chat: MeasureChatPieces; sheets: MeasureSheetPieces };
const named = (pieces: MeasurePieces) => `chat ${pieces.chat}, fogli ${pieces.sheets}`;
const PIECES: readonly MeasurePieces[] = MEASURE_CHAT_PIECES.flatMap((chat) =>
  MEASURE_SHEET_PIECES.map((sheets) => ({ chat, sheets })),
);
/** The share of the words in the weighted fusion, and of recency in the mix, that are tried. */
export const MEASURE_WEIGHTS = [0.3, 0.5, 0.7] as const;
export const MEASURE_RECENCY = [0.1, 0.2, 0.3] as const;

export type MeasureRun = (
  arm: MeasureArm,
  asked?: readonly MeasureQuestion[],
) => Promise<MeasureRecord[]>;

/** The right source in the first 5, then at the first place: how two arms are compared. */
function better(questions: readonly MeasureQuestion[], a: MeasureRecord[], b: MeasureRecord[]) {
  const [left, right] = [scoreMeasure(questions, a, 0).all, scoreMeasure(questions, b, 0).all];
  return left.top5 - right.top5 || left.first - right.first;
}

export type MeasureChoice = {
  /** How the texts are cut for the search by words. */
  words: MeasurePieces;
  /** Per model: how the texts are cut for meaning, how the two lists are joined, how much recency counts. */
  models: Record<string, { meaning: MeasurePieces; fusion: "ranghi" | number; recency: number }>;
};

/** Tries every way on the open questions and says which is best. Nothing here sees a kept-apart question's result. */
export async function measureExplore(input: {
  units: readonly MeasureUnit[];
  open: readonly MeasureQuestion[];
  everyQuestion: readonly MeasureQuestion[];
  model: MeasureModel;
  service: KoalaFingerprintModel;
  directory: string;
  run: MeasureRun;
}) {
  const { units, open, model, run } = input;
  const fingerprints = await measureFingerprints(input.service, input.directory, {
    query: model.queryPrefix,
    passage: model.passagePrefix,
  });
  // The fingerprint of every question is saved now, so the last run needs no service. A
  // fingerprint is not a result: no kept-apart question is searched or counted here.
  for (const question of input.everyQuestion) await fingerprints.ofQuestion(question.question);
  fingerprints.calls();

  const tried: Array<{ name: string; records: MeasureRecord[] }> = [];
  const attempt = async (name: string, search: MeasureSearch) => {
    const records = await run({ name, counts: true, search }, open);
    tried.push({ name, records });
    return records;
  };
  const best = <Item extends { records: MeasureRecord[] }>(items: readonly Item[]): Item =>
    items.reduce((chosen, item) =>
      better(open, item.records, chosen.records) > 0 ? item : chosen,
    );

  const words = [];
  for (const pieces of PIECES)
    words.push({
      value: pieces,
      records: await attempt(
        `esplora: parole [${named(pieces)}]`,
        measureKeywordSearch(measureIndex(units, pieces)),
      ),
    });
  const meaning = [];
  for (const pieces of PIECES)
    meaning.push({
      value: pieces,
      records: await attempt(
        `esplora: significato ${model.key} [${named(pieces)}]`,
        await measureMeaningSearch(measureIndex(units, pieces), fingerprints),
      ),
    });
  const [wordPieces, meaningPieces] = [best(words).value, best(meaning).value];
  const meaningIndex = measureIndex(units, meaningPieces);
  const byWords = measureKeywordSearch(measureIndex(units, wordPieces));
  const byMeaning = await measureMeaningSearch(meaningIndex, fingerprints);

  const fusions: Array<{
    value: "ranghi" | number;
    search: MeasureSearch;
    records: MeasureRecord[];
  }> = [];
  const ranks = measureRankFusion(byWords, byMeaning, "second");
  fusions.push({
    value: "ranghi",
    search: ranks,
    records: await attempt(`esplora: fusione per ranghi ${model.key}`, ranks),
  });
  for (const weight of MEASURE_WEIGHTS) {
    const search = measureWeightedFusion(byWords, byMeaning, weight, "second");
    fusions.push({
      value: weight,
      search,
      records: await attempt(`esplora: fusione pesata ${model.key} [parole ${weight}]`, search),
    });
  }
  const fusion = best(fusions);
  const recencies = [{ value: 0, records: fusion.records }];
  for (const weight of MEASURE_RECENCY)
    recencies.push({
      value: weight,
      records: await attempt(
        `esplora: fusione ${model.key} + recente [${weight}]`,
        measureWithRecency(fusion.search, meaningIndex, weight),
      ),
    });
  return {
    modello: model.model,
    scelta: {
      parole: wordPieces,
      significato: meaningPieces,
      fusione: fusion.value,
      recente: best(recencies).value,
    },
    prove: tried.map(({ name, records }) => {
      const score = scoreMeasure(open, records, 0);
      return {
        braccio: name,
        primo: score.all.first,
        primi5: score.all.top5,
        primi20: score.all.top20,
        perTipo: Object.fromEntries(
          Object.entries(score.byType).map(([type, value]) => [type, value.top5]),
        ),
        superateDavanti: score.all.supersededFirst,
      };
    }),
  };
}

/**
 * The choices, made by `--esplora` on the open questions and written here by hand afterwards,
 * so that the last run is fixed before a kept-apart question is asked.
 */
export const MEASURE_CHOICES: MeasureChoice | null = {
  // 23/11/2026, on the 105 open questions (the files `esplorazione-<modello>.json`).
  words: { chat: "finestra", sheets: "paragrafi" },
  models: {
    "e5-base": { meaning: { chat: "singolo", sheets: "paragrafi" }, fusion: 0.3, recency: 0 },
    "granite-97m": { meaning: { chat: "coppia", sheets: "titoli" }, fusion: 0.3, recency: 0.3 },
    "granite-311m": { meaning: { chat: "singolo", sheets: "titoli" }, fusion: 0.3, recency: 0 },
    "e5-base-8bit": { meaning: { chat: "singolo", sheets: "titoli" }, fusion: 0.3, recency: 0.3 },
    "granite-311m-8bit": {
      meaning: { chat: "singolo", sheets: "paragrafi" },
      fusion: 0.3,
      recency: 0.1,
    },
  },
};

/** The arms of the last run for one model, from the choices and the saved fingerprints. */
export async function measureChosenArms(input: {
  units: readonly MeasureUnit[];
  model: MeasureModel;
  service: KoalaFingerprintModel;
  directory: string;
  choice: MeasureChoice;
}): Promise<MeasureArm[]> {
  const { units, model, choice } = input;
  const chosen = choice.models[model.key];
  if (!chosen) return [];
  const fingerprints = await measureFingerprints(input.service, input.directory, {
    query: model.queryPrefix,
    passage: model.passagePrefix,
  });
  const index = measureIndex(units, chosen.meaning);
  const byWords = measureKeywordSearch(measureIndex(units, choice.words));
  const byMeaning = await measureMeaningSearch(index, fingerprints);
  const fused =
    chosen.fusion === "ranghi"
      ? measureRankFusion(byWords, byMeaning, "second")
      : measureWeightedFusion(byWords, byMeaning, chosen.fusion, "second");
  const how = chosen.fusion === "ranghi" ? "per ranghi" : `pesata, parole ${chosen.fusion}`;
  return [
    { name: `significato (${model.key})`, counts: true, search: byMeaning },
    { name: `parole + significato (${model.key}, fusione ${how})`, counts: true, search: fused },
    ...(chosen.recency
      ? [
          {
            name: `parole + significato + più recente (${model.key}, ${chosen.recency})`,
            counts: true,
            search: measureWithRecency(fused, index, chosen.recency),
          },
        ]
      : []),
  ];
}
