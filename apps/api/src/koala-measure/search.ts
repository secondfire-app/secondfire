import type { KoalaExamPassageRef } from "@rakazo/core";
import {
  koalaCosine,
  koalaFuseRanks,
  koalaItalianTermSet,
  koalaItalianWords,
  koalaKeywordScores,
} from "@rakazo/core";
import type { MeasureChunk, MeasureUnit } from "./corpus.js";
import type { MeasurePiecesOptions } from "./pieces.js";
import { measurePieces } from "./pieces.js";

/**
 * Koala fork, misura della memoria: the arms that search the single point. Each takes a
 * question and returns places in order, with how sure it is: the measure decides from that
 * number when an arm says «non ne abbiamo parlato».
 */
export type MeasureHit = { key: string; ref: KoalaExamPassageRef; score: number };
export type MeasureAnswer = {
  hits: MeasureHit[];
  /** How strong the best place is, on the arm's own scale; 0 when nothing came back. */
  confidence: number;
  modelCalls: number;
};
export type MeasureSearch = (question: string) => Promise<MeasureAnswer>;

export const MEASURE_RESULTS = 20;

/** Best piece per place, places in order of score; superseded places after the others. */
function rank(
  scored: ReadonlyArray<{ id: string; score: number }>,
  chunks: ReadonlyMap<string, MeasureChunk>,
  units: ReadonlyMap<string, MeasureUnit>,
  demote?: ReadonlySet<string>,
): MeasureHit[] {
  const best = new Map<string, number>();
  for (const item of scored) {
    const unit = chunks.get(item.id)!.unit;
    if (item.score > (best.get(unit) ?? Number.NEGATIVE_INFINITY)) best.set(unit, item.score);
  }
  return [...best]
    .map(([key, score]) => ({ key, ref: units.get(key)!.ref, score }))
    .sort(
      (a, b) =>
        Number(demote?.has(a.key) ?? false) - Number(demote?.has(b.key) ?? false) ||
        b.score - a.score ||
        a.key.localeCompare(b.key),
    );
}

export type MeasureIndex = {
  units: ReadonlyMap<string, MeasureUnit>;
  chunks: ReadonlyMap<string, MeasureChunk>;
  list: readonly MeasureChunk[];
  /** Places a fact key marks as superseded: they come after the others. */
  demote: ReadonlySet<string>;
};

/**
 * A fact or a date taken out of a place, as one more key that points back to it. A key marked
 * «superato» says its place no longer holds: the place stays findable, after the valid ones.
 */
export type MeasureFactKey = { unit: string; text: string; superseded: boolean };

export function measureIndex(
  units: readonly MeasureUnit[],
  options: MeasurePiecesOptions & { factKeys?: readonly MeasureFactKey[] } = {},
): MeasureIndex {
  const list = [
    ...measurePieces(units, options),
    ...(options.factKeys ?? []).map((key, index) => ({
      id: `${key.unit}#chiave-${index}`,
      unit: key.unit,
      text: key.text,
    })),
  ];
  return {
    units: new Map(units.map((unit) => [unit.key, unit])),
    chunks: new Map(list.map((chunk) => [chunk.id, chunk])),
    list,
    demote: new Set(
      (options.factKeys ?? []).filter((key) => key.superseded).map((key) => key.unit),
    ),
  };
}

/** Words in OR, BM25 order (packages/core/src/koala-search/keyword.ts), best piece per place. */
export function measureKeywordSearch(index: MeasureIndex): MeasureSearch {
  return async (question) => {
    const terms = koalaItalianTermSet(question);
    const hits = rank(
      koalaKeywordScores(question, index.list),
      index.chunks,
      index.units,
      index.demote,
    );
    return {
      hits: hits.slice(0, MEASURE_RESULTS),
      // Per word asked: a long question does not look surer than a short one.
      confidence: hits.length && terms.length ? hits[0]!.score / terms.length : 0,
      modelCalls: 0,
    };
  };
}

/**
 * Words the store does not know (a typo, a cut word, a missing accent) and the known words
 * that look like them. On the server it is `unaccent` and `pg_trgm`: see lexicon.ts.
 */
export type MeasureLexicon = { similar(words: readonly string[]): Promise<Map<string, string[]>> };

/** The same search by words, after adding to the question the known words that look like its unknown ones. */
export function measureFuzzyKeywordSearch(
  index: MeasureIndex,
  lexicon: MeasureLexicon,
): MeasureSearch {
  const words = measureKeywordSearch(index);
  return async (question) => {
    const similar = await lexicon.similar(koalaItalianWords(question));
    const added = [...similar.values()].flat();
    return words(added.length ? `${question} ${added.join(" ")}` : question);
  };
}

/** A fingerprint model as the product names it (`KoalaFingerprintModel`), with what a search needs. */
export type MeasureFingerprints = {
  model: string;
  /** Fingerprints of pieces, read from the store or computed once and saved. */
  ofChunks(chunks: readonly MeasureChunk[]): Promise<Map<string, number[]>>;
  /** The fingerprint of a question: computed at every question. */
  ofQuestion(question: string): Promise<number[]>;
  /** Model calls made since the last reading. */
  calls(): number;
};

/** By meaning: cosine between the question and every piece, exact (no approximate index). */
export async function measureMeaningSearch(
  index: MeasureIndex,
  fingerprints: MeasureFingerprints,
): Promise<MeasureSearch> {
  const vectors = await fingerprints.ofChunks(index.list);
  fingerprints.calls();
  return async (question) => {
    const asked = await fingerprints.ofQuestion(question);
    const scored = index.list.map((chunk) => ({
      id: chunk.id,
      score: koalaCosine(asked, vectors.get(chunk.id)!),
    }));
    const hits = rank(scored, index.chunks, index.units, index.demote);
    return {
      hits: hits.slice(0, MEASURE_RESULTS),
      confidence: hits[0]?.score ?? 0,
      modelCalls: fingerprints.calls(),
    };
  };
}

const byKey = (hits: readonly MeasureHit[]) => new Map(hits.map((hit) => [hit.key, hit]));

/** Fusion by ranks (reciprocal rank fusion, k = 60): each list votes with the place's rank. */
export function measureRankFusion(
  first: MeasureSearch,
  second: MeasureSearch,
  /** Whose strength the joined list carries, for «non ne abbiamo parlato». */
  sure: "first" | "second" = "first",
): MeasureSearch {
  return async (question) => {
    const [a, b] = await Promise.all([first(question), second(question)]);
    const places = new Map([...byKey(a.hits), ...byKey(b.hits)]);
    const hits = koalaFuseRanks([a.hits.map((hit) => hit.key), b.hits.map((hit) => hit.key)])
      .slice(0, MEASURE_RESULTS)
      .map(({ id, score }) => ({ key: id, ref: places.get(id)!.ref, score }));
    return {
      hits,
      confidence: sure === "second" ? b.confidence : a.confidence,
      modelCalls: a.modelCalls + b.modelCalls,
    };
  };
}

/**
 * Weighted fusion: each list's scores are brought to 0-1 (its best is 1) and summed with a
 * weight. `weight` is the share of the first list.
 */
export function measureWeightedFusion(
  first: MeasureSearch,
  second: MeasureSearch,
  weight = 0.5,
  sure: "first" | "second" = "first",
): MeasureSearch {
  const normal = (hits: readonly MeasureHit[]) => {
    const top = hits[0]?.score ?? 0;
    const low = hits.at(-1)?.score ?? 0;
    return new Map(hits.map((hit) => [hit.key, top > low ? (hit.score - low) / (top - low) : 1]));
  };
  return async (question) => {
    const [a, b] = await Promise.all([first(question), second(question)]);
    const [left, right] = [normal(a.hits), normal(b.hits)];
    const places = new Map([...byKey(a.hits), ...byKey(b.hits)]);
    const hits = [...places.values()]
      .map((hit) => ({
        ...hit,
        score: weight * (left.get(hit.key) ?? 0) + (1 - weight) * (right.get(hit.key) ?? 0),
      }))
      .sort((x, y) => y.score - x.score || x.key.localeCompare(y.key))
      .slice(0, MEASURE_RESULTS);
    return {
      hits,
      confidence: sure === "second" ? b.confidence : a.confidence,
      modelCalls: a.modelCalls + b.modelCalls,
    };
  };
}

/** A second model that reads the question beside each candidate and scores the pair. */
export type MeasureReranker = {
  model: string;
  scores(question: string, texts: readonly string[]): Promise<number[]>;
};

/** Optional reordering of the first `depth` places by a second model. Off unless one is given. */
export function measureReranked(
  search: MeasureSearch,
  index: MeasureIndex,
  reranker: MeasureReranker,
  depth = MEASURE_RESULTS,
): MeasureSearch {
  return async (question) => {
    const found = await search(question);
    const head = found.hits.slice(0, depth);
    const scores = await reranker.scores(
      question,
      head.map((hit) => index.units.get(hit.key)!.text),
    );
    const hits = head
      .map((hit, position) => ({ ...hit, score: scores[position]! }))
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    return {
      ...found,
      hits: [...hits, ...found.hits.slice(depth)],
      modelCalls: found.modelCalls + 1,
    };
  };
}

/**
 * The newer place first, a little: among the places found, the score (brought to 0-1) is
 * mixed with how recent the place is. Chats and sheets carry the day they were said or
 * changed; practice memory is already the valid one, so it counts as today; a place without
 * a day counts as half-way.
 */
export function measureWithRecency(
  search: MeasureSearch,
  index: MeasureIndex,
  weight: number,
): MeasureSearch {
  const days = [...index.units.values()].flatMap((unit) =>
    unit.day ? [Date.parse(unit.day)] : [],
  );
  const [oldest, newest] = [Math.min(...days), Math.max(...days)];
  const recency = (key: string) => {
    const unit = index.units.get(key)!;
    if (unit.deposit === "pratica") return 1;
    if (!unit.day || newest === oldest) return 0.5;
    return (Date.parse(unit.day) - oldest) / (newest - oldest);
  };
  return async (question) => {
    const found = await search(question);
    if (!weight || !found.hits.length) return found;
    const top = found.hits[0]!.score;
    const low = found.hits.at(-1)!.score;
    const hits = found.hits
      .map((hit) => ({
        ...hit,
        score:
          (1 - weight) * (top > low ? (hit.score - low) / (top - low) : 1) +
          weight * recency(hit.key),
      }))
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    return { ...found, hits };
  };
}
