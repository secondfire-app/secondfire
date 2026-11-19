import { koalaItalianTerms } from "./italian.js";

/**
 * Koala fork, memoria fase 3 blocco B: search by meaning, only prepared. A deterministic fake
 * fingerprint proves the mechanism in tests; reciprocal rank fusion joins the words list and the
 * meaning list. No real fingerprint model is wired: the owner approves one, after a measure.
 */
export type KoalaRankedItem = { id: string; score: number };

export const KOALA_FAKE_FINGERPRINT_DIMENSIONS = 64;

/** 32-bit FNV-1a: plain JavaScript, so the module also loads in the browser bundle. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * A fingerprint for tests only: hashed terms in a fixed number of buckets, normalized. Words
 * with the same root land together; it knows nothing about meaning. Never a real provider.
 */
export function koalaFakeFingerprint(
  text: string,
  dimensions = KOALA_FAKE_FINGERPRINT_DIMENSIONS,
): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  for (const term of koalaItalianTerms(text)) {
    const hash = fnv1a(term);
    vector[hash % dimensions]! += hash & 0x80000000 ? -1 : 1;
  }
  const norm = Math.hypot(...vector);
  return norm ? vector.map((value) => value / norm) : vector;
}

export function koalaCosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new Error("Fingerprints of different sizes");
  let dot = 0;
  let left = 0;
  let right = 0;
  for (let index = 0; index < a.length; index++) {
    dot += a[index]! * b[index]!;
    left += a[index]! * a[index]!;
    right += b[index]! * b[index]!;
  }
  return left && right ? dot / Math.sqrt(left * right) : 0;
}

export const KOALA_RANK_FUSION_K = 60;

/** Reciprocal rank fusion: each list adds 1 / (k + rank). Ties keep the first list's order. */
export function koalaFuseRanks(
  lists: ReadonlyArray<readonly string[]>,
  k = KOALA_RANK_FUSION_K,
): KoalaRankedItem[] {
  const scores = new Map<string, number>();
  const first = new Map<string, number>();
  for (const [listIndex, list] of lists.entries())
    for (const [rank, id] of list.entries()) {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
      if (!first.has(id)) first.set(id, listIndex * 1_000_000 + rank);
    }
  return [...scores]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || first.get(a.id)! - first.get(b.id)!);
}
