import { koalaItalianTerms } from "./italian.js";

/**
 * Koala fork, memoria: ricerca unica (23/11/2026). The order of the places found, by words
 * (BM25) and by meaning (cosine with the question's fingerprint), joined by a weighted sum.
 * It is the arithmetic of the measure (apps/api/src/koala-measure/search.ts), over pieces
 * the caller has already filtered by permission: nothing here knows who asks.
 */
export type KoalaMemoryRankPiece = {
  /** The place this piece speaks for. */
  place: string;
  /** Terms of the text searched by words (`koalaItalianTerms`), computed once. */
  terms: readonly string[];
  /** The fingerprint, normalized to length 1; absent until the model has read the piece. */
  vector?: Float32Array;
};
export type KoalaMemoryRanked = { place: string; score: number };

/** Places each list keeps before they are joined, and that a search returns at most. */
export const KOALA_MEMORY_RANK_PLACES = 20;
/** The share of the words in the joined list: 0,3 words and 0,7 meaning (part 2). */
export const KOALA_MEMORY_WORDS_WEIGHT = 0.3;

const BM25_K1 = 1.2;
const BM25_B = 0.75;

const order = (a: KoalaMemoryRanked, b: KoalaMemoryRanked) =>
  b.score - a.score || a.place.localeCompare(b.place);

/** The best piece speaks for its place. */
function bestPerPlace(scored: Iterable<readonly [place: string, score: number]>) {
  const best = new Map<string, number>();
  for (const [place, score] of scored)
    if (score > (best.get(place) ?? Number.NEGATIVE_INFINITY)) best.set(place, score);
  return [...best].map(([place, score]) => ({ place, score })).sort(order);
}

/** BM25 over the pieces; a piece without a term of the question is left out. */
export function koalaMemoryWordsRank(
  question: string,
  pieces: readonly KoalaMemoryRankPiece[],
): KoalaMemoryRanked[] {
  const asked = [...new Set(koalaItalianTerms(question))];
  if (!asked.length || !pieces.length) return [];
  const average = pieces.reduce((sum, piece) => sum + piece.terms.length, 0) / pieces.length || 1;
  const wanted = new Set(asked);
  const frequency = new Map<string, number>();
  const counts: Array<Map<string, number> | null> = pieces.map((piece) => {
    let found: Map<string, number> | null = null;
    for (const term of piece.terms) {
      if (!wanted.has(term)) continue;
      found ??= new Map();
      found.set(term, (found.get(term) ?? 0) + 1);
    }
    if (found) for (const term of found.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    return found;
  });
  const scored: Array<readonly [string, number]> = [];
  for (const [index, piece] of pieces.entries()) {
    const found = counts[index];
    if (!found) continue;
    let score = 0;
    for (const term of asked) {
      const tf = found.get(term) ?? 0;
      if (!tf) continue;
      const df = frequency.get(term) ?? 0;
      const idf = Math.log(1 + (pieces.length - df + 0.5) / (df + 0.5));
      score +=
        (idf * tf * (BM25_K1 + 1)) /
        (tf + BM25_K1 * (1 - BM25_B + (BM25_B * piece.terms.length) / average));
    }
    if (score > 0) scored.push([piece.place, score]);
  }
  return bestPerPlace(scored);
}

/** A fingerprint brought to length 1, so that the cosine is a plain product. */
export function koalaNormalizeFingerprint(vector: ArrayLike<number>): Float32Array {
  const out = Float32Array.from(vector);
  let sum = 0;
  for (let index = 0; index < out.length; index++) sum += out[index]! * out[index]!;
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let index = 0; index < out.length; index++) out[index]! /= norm;
  return out;
}

/** Cosine between the question and every piece that has a fingerprint: exact, no approximate index. */
export function koalaMemoryMeaningRank(
  question: Float32Array,
  pieces: readonly KoalaMemoryRankPiece[],
): KoalaMemoryRanked[] {
  const scored: Array<readonly [string, number]> = [];
  for (const piece of pieces) {
    const vector = piece.vector;
    if (!vector || vector.length !== question.length) continue;
    let dot = 0;
    for (let index = 0; index < vector.length; index++) dot += vector[index]! * question[index]!;
    scored.push([piece.place, dot]);
  }
  return bestPerPlace(scored);
}

/**
 * Weighted fusion: each list's first places are brought to 0-1 (its best is 1) and summed with
 * a weight. `weight` is the share of the first list.
 */
export function koalaMemoryFuse(
  first: readonly KoalaMemoryRanked[],
  second: readonly KoalaMemoryRanked[],
  weight = KOALA_MEMORY_WORDS_WEIGHT,
  places = KOALA_MEMORY_RANK_PLACES,
): KoalaMemoryRanked[] {
  const [a, b] = [first.slice(0, places), second.slice(0, places)];
  const normal = (hits: readonly KoalaMemoryRanked[]) => {
    const top = hits[0]?.score ?? 0;
    const low = hits.at(-1)?.score ?? 0;
    return new Map(
      hits.map((hit) => [hit.place, top > low ? (hit.score - low) / (top - low) : 1]),
    );
  };
  const [left, right] = [normal(a), normal(b)];
  return [...new Set([...left.keys(), ...right.keys()])]
    .map((place) => ({
      place,
      score: weight * (left.get(place) ?? 0) + (1 - weight) * (right.get(place) ?? 0),
    }))
    .sort(order)
    .slice(0, places);
}
