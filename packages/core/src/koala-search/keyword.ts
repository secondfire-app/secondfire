import { koalaItalianTerms } from "./italian.js";

/**
 * Koala fork, memoria fase 3: how the server orders what it found by words. Scores (BM25) are
 * computed after decryption, only over rows the permissions and the practice already allowed.
 */
export type KoalaScoredItem = { id: string; score: number };

const BM25_K1 = 1.2;
const BM25_B = 0.75;

/** BM25 over the candidates. Items without a query term score 0 and are left out. */
export function koalaKeywordScores(
  query: string,
  items: ReadonlyArray<{ id: string; text: string; boost?: number }>,
): KoalaScoredItem[] {
  const queryTerms = [...new Set(koalaItalianTerms(query))];
  if (!queryTerms.length || !items.length) return [];
  const documents = items.map((item) => ({ ...item, terms: koalaItalianTerms(item.text) }));
  const average =
    documents.reduce((sum, document) => sum + document.terms.length, 0) / documents.length || 1;
  const frequency = new Map<string, number>();
  for (const document of documents)
    for (const term of new Set(document.terms))
      if (queryTerms.includes(term)) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  const scores: KoalaScoredItem[] = [];
  for (const document of documents) {
    const counts = new Map<string, number>();
    for (const term of document.terms) counts.set(term, (counts.get(term) ?? 0) + 1);
    let score = 0;
    for (const term of queryTerms) {
      const tf = counts.get(term) ?? 0;
      if (!tf) continue;
      const df = frequency.get(term) ?? 0;
      const idf = Math.log(1 + (documents.length - df + 0.5) / (df + 0.5));
      score +=
        (idf * tf * (BM25_K1 + 1)) /
        (tf + BM25_K1 * (1 - BM25_B + (BM25_B * document.terms.length) / average));
    }
    if (score > 0) scores.push({ id: document.id, score: score * (document.boost ?? 1) });
  }
  return scores.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
