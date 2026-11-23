import { koalaCosine, koalaFakeFingerprint, koalaFuseRanks } from "@rakazo/core";
import type { KoalaSearchHit, KoalaSearchInput, KoalaSearchResult, PrismaClient } from "@rakazo/db";
import {
  KOALA_SEARCH_LIMITS,
  koalaPracticeMemoryItems,
  koalaSearchHitKey,
  searchKoalaPracticeMemory,
} from "@rakazo/db";
import { KOALA_APPROVED_FINGERPRINT_MODELS } from "./koala-fingerprint-models.js";
import type { KoalaModelGateway } from "./koala-model-gateway.js";
import type { ModelProviderConnectionType } from "./model-provider-policy.js";

/**
 * Koala fork, memoria fase 3 blocco B (passo 3 della catena): search by meaning, prepared and
 * off. Fingerprints are model calls, so they go through Koala Gateway like any other; the
 * gateway checks the declared model and records the decision. Nothing turns it on today:
 * no fingerprint model is approved, and the setting alone does not count. A deterministic fake
 * fingerprint runs only in the measurement, to prove the mechanism, never to decide.
 * Without pgvector there is no vector table: fingerprints are computed when asked, over the
 * practice's valid rows, and never stored.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type Actor = { spaceId: string; userId: string; botId?: string };

export type KoalaFingerprintModel = {
  provider: string;
  model: string;
  method: ModelProviderConnectionType;
  endpoint?: string;
  /** The installation's own service (KOALA_FINGERPRINT_URL): the Gateway admits it as such. */
  operator?: boolean;
  fingerprint(texts: readonly string[]): Promise<number[][]>;
};

export const KOALA_FAKE_FINGERPRINT_MODEL = "koala-impronta-finta";
export const KOALA_FINGERPRINT_PURPOSE = "impronte della memoria";

/** For tests and the measurement: a local model on a loopback address, never contacted. */
export function koalaFakeFingerprintModel(endpoint: string): KoalaFingerprintModel {
  return {
    provider: "local",
    model: KOALA_FAKE_FINGERPRINT_MODEL,
    method: "api-key",
    endpoint,
    fingerprint: async (texts) => texts.map((text) => koalaFakeFingerprint(text)),
  };
}

export { KOALA_APPROVED_FINGERPRINT_MODELS };

export type KoalaMeaningSearch = { model: KoalaFingerprintModel; use: "approved" | "measurement" };

/**
 * The only way to obtain a meaning search. An approved component is always accepted; the fake
 * one only for the measurement. Anything else stays off.
 */
export function koalaMeaningSearch(
  model: KoalaFingerprintModel,
  options: { measurement?: boolean } = {},
): KoalaMeaningSearch | null {
  if (KOALA_APPROVED_FINGERPRINT_MODELS.includes(`${model.provider}/${model.model}`))
    return { model, use: "approved" };
  if (options.measurement && model.model === KOALA_FAKE_FINGERPRINT_MODEL)
    return { model, use: "measurement" };
  return null;
}

/**
 * What the running installation uses: off, and why. There is no setting to turn it on: an
 * approved component in `KOALA_APPROVED_FINGERPRINT_MODELS` is the only switch.
 */
export function koalaMeaningSearchSetting(): { enabled: boolean; reason: string } {
  return KOALA_APPROVED_FINGERPRINT_MODELS.length
    ? { enabled: true, reason: "componente di impronte approvato" }
    : { enabled: false, reason: "spenta: nessun componente di impronte è approvato" };
}

/** One gateway decision per batch of texts; the texts themselves are never written anywhere. */
export async function koalaFingerprints(
  gateway: KoalaModelGateway,
  actor: Actor,
  search: KoalaMeaningSearch,
  texts: readonly string[],
): Promise<{ vectors: number[][]; calls: number }> {
  const vectors: number[][] = [];
  let calls = 0;
  for (let start = 0; start < texts.length; start += 256) {
    const batch = texts.slice(start, start + 256);
    calls++;
    const result = await gateway.call(
      {
        userId: actor.userId,
        spaceId: actor.spaceId,
        botId: actor.botId,
        provider: search.model.provider,
        model: search.model.model,
        method: search.model.method,
        endpoint: search.model.endpoint,
        purpose: KOALA_FINGERPRINT_PURPOSE,
        ...(search.model.operator
          ? { operation: "fingerprint" as const, operatorFingerprintEndpoint: true }
          : {}),
      },
      () => search.model.fingerprint(batch),
    );
    if (result.length !== batch.length)
      throw new Error("Koala fingerprints: wrong number of vectors");
    vectors.push(...result);
  }
  return { vectors, calls };
}

export type KoalaPracticeSearchResult = KoalaSearchResult & {
  /** How the list was made: words only, or words and meaning joined by rank fusion. */
  mode: "parole" | "doppia";
  modelCalls: number;
  /** The words list with its own scores: fused scores cannot be compared with each other. */
  keyword: KoalaSearchHit[];
};

/**
 * Passi 1-3: search by words; with a meaning search, also by meaning over the same valid rows,
 * then reciprocal rank fusion of the two lists. Off (null), it is the search by words.
 */
export async function koalaSearchPractice(
  deps: { prisma: Db; gateway: KoalaModelGateway; meaning?: KoalaMeaningSearch | null },
  actor: Actor,
  input: KoalaSearchInput,
): Promise<KoalaPracticeSearchResult> {
  const words = await searchKoalaPracticeMemory(deps.prisma, actor, input);
  if (!deps.meaning) return { ...words, mode: "parole", modelCalls: 0, keyword: words.hits };
  const items = await koalaPracticeMemoryItems(deps.prisma, actor, input);
  if (!items.length) return { ...words, mode: "doppia", modelCalls: 0, keyword: words.hits };
  const { vectors, calls } = await koalaFingerprints(deps.gateway, actor, deps.meaning, [
    input.query.slice(0, 2_000),
    ...items.map((item) => item.text),
  ]);
  const [question, ...rows] = vectors;
  const meaningOrder = items
    .map((item, index) => ({
      key: koalaSearchHitKey(item),
      score: koalaCosine(question!, rows[index]!),
    }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
    .slice(0, KOALA_SEARCH_LIMITS.hits)
    .map((row) => row.key);
  const byKey = new Map<string, KoalaSearchHit>(
    items.map((item) => [koalaSearchHitKey(item), item]),
  );
  for (const hit of words.hits) byKey.set(koalaSearchHitKey(hit), hit);
  const fused = koalaFuseRanks([words.hits.map(koalaSearchHitKey), meaningOrder])
    .slice(0, Math.min(input.limit ?? KOALA_SEARCH_LIMITS.hits, 100))
    .map(({ id, score }) => ({ ...byKey.get(id)!, score }) as KoalaSearchHit);
  return { ...words, hits: fused, mode: "doppia", modelCalls: calls, keyword: words.hits };
}
