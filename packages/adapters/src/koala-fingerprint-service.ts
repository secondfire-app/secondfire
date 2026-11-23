import {
  KOALA_FINGERPRINT_PASSAGE_PREFIX,
  KOALA_FINGERPRINT_QUERY_PREFIX,
  koalaCosine,
  koalaFingerprintInputsPrefixed,
  koalaFingerprintPassage,
  koalaFingerprintQuestion,
} from "@rakazo/core";
import { koalaFingerprintModelApproved } from "./koala-fingerprint-models.js";
import type { KoalaFingerprintModel, KoalaMeaningSearch } from "./koala-memory-meaning.js";
import { koalaFingerprints, koalaMeaningSearch } from "./koala-memory-meaning.js";
import type { KoalaModelGateway } from "./koala-model-gateway.js";

/**
 * Koala fork, memoria: ricerca unica (23/11/2026). The installation's own fingerprint service:
 * Hugging Face text-embeddings-inference with `intfloat/multilingual-e5-base`, one more
 * container of the composition, on an internal network with no port and no way out.
 *
 *   KOALA_FINGERPRINT_URL    its address, for instance http://impronte:80. Unset: search by
 *                            meaning is off and every search is by words.
 *   KOALA_FINGERPRINT_MODEL  the model it serves; default intfloat/multilingual-e5-base.
 *
 * Every call passes Koala Gateway under «impronte della memoria». If the service is off or
 * slow, callers fall back to words: nothing here throws at boot.
 */
export const KOALA_FINGERPRINT_DEFAULT_MODEL = "intfloat/multilingual-e5-base";
/** A question waits this long for its fingerprint, then the search goes on by words. */
export const KOALA_FINGERPRINT_QUESTION_TIMEOUT_MS = 2_500;
/** A block of pieces waits this long: the sweep tries again at its next pass. */
export const KOALA_FINGERPRINT_BATCH_TIMEOUT_MS = 60_000;
/** Pieces per request to the service (its own default limit is 32). */
export const KOALA_FINGERPRINT_BATCH = 32;

/** Loopback, a private network, or a bare service name: never an address on the internet. */
export function koalaIsLocalAddress(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password)
    return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return (
    host === "localhost" ||
    host === "::1" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^[a-z0-9][a-z0-9_-]*$/.test(host)
  );
}

export class KoalaFingerprintPrefixError extends Error {
  constructor() {
    super(
      `Koala fingerprints: every text must start with «${KOALA_FINGERPRINT_QUERY_PREFIX}» or «${KOALA_FINGERPRINT_PASSAGE_PREFIX}».`,
    );
  }
}

export type KoalaFingerprintService = {
  model: KoalaFingerprintModel;
  /** `provider/model`, as it is stored next to each fingerprint. */
  name: string;
};

/**
 * The service as a fingerprint model. It refuses a text without its prefix before anything is
 * sent: a forgotten prefix lowers the quality without any error from the model.
 */
export function koalaFingerprintServiceModel(
  url: string,
  model: string,
  fetcher: typeof fetch = fetch,
): KoalaFingerprintModel {
  if (!koalaIsLocalAddress(url))
    throw new Error("KOALA_FINGERPRINT_URL must be a local address: the service has no way out.");
  const base = url.replace(/\/+$/, "");
  return {
    provider: "local",
    model,
    method: "api-key",
    endpoint: base,
    operator: true,
    fingerprint: async (texts) => {
      if (!koalaFingerprintInputsPrefixed(texts)) throw new KoalaFingerprintPrefixError();
      const question = texts.length === 1 && texts[0]!.startsWith(KOALA_FINGERPRINT_QUERY_PREFIX);
      const response = await fetcher(`${base}/embed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // The service cuts a text longer than the model reads instead of refusing the block.
        body: JSON.stringify({ inputs: texts, truncate: true }),
        signal: AbortSignal.timeout(
          question ? KOALA_FINGERPRINT_QUESTION_TIMEOUT_MS : KOALA_FINGERPRINT_BATCH_TIMEOUT_MS,
        ),
      });
      if (!response.ok)
        throw new Error(`Koala fingerprints: the service answers ${response.status}.`);
      const vectors = (await response.json()) as number[][];
      if (!Array.isArray(vectors) || vectors.length !== texts.length)
        throw new Error("Koala fingerprints: wrong number of vectors");
      return vectors;
    },
  };
}

/** The service named by the settings, or null when it is not set or its model is not approved. */
export function koalaFingerprintServiceFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
): KoalaFingerprintService | null {
  const url = env.KOALA_FINGERPRINT_URL?.trim();
  if (!url) return null;
  const model = env.KOALA_FINGERPRINT_MODEL?.trim() || KOALA_FINGERPRINT_DEFAULT_MODEL;
  if (!koalaFingerprintModelApproved("local", model))
    throw new Error(
      `KOALA_FINGERPRINT_MODEL names a model the owner has not approved for fingerprints: ${model}`,
    );
  return { model: koalaFingerprintServiceModel(url, model, fetcher), name: `local/${model}` };
}

type Actor = { spaceId: string; userId: string; botId?: string };

/** What a search and the index sweep ask the service, always through Koala Gateway. */
export type KoalaMemoryFingerprints = {
  name: string;
  /** The fingerprint of a question («query: » is added here). */
  ofQuestion(actor: Actor, question: string): Promise<number[]>;
  /** The fingerprints of pieces of text («passage: » is added here), in the same order. */
  ofPassages(actor: Actor, texts: readonly string[]): Promise<number[][]>;
};

export function koalaMemoryFingerprints(
  gateway: KoalaModelGateway,
  service: KoalaFingerprintService,
): KoalaMemoryFingerprints | null {
  const search: KoalaMeaningSearch | null = koalaMeaningSearch(service.model);
  if (!search) return null;
  return {
    name: service.name,
    ofQuestion: async (actor, question) => {
      const { vectors } = await koalaFingerprints(gateway, actor, search, [
        koalaFingerprintQuestion(question),
      ]);
      return vectors[0]!;
    },
    ofPassages: async (actor, texts) => {
      const vectors: number[][] = [];
      for (let start = 0; start < texts.length; start += KOALA_FINGERPRINT_BATCH) {
        const batch = texts.slice(start, start + KOALA_FINGERPRINT_BATCH);
        vectors.push(
          ...(await koalaFingerprints(gateway, actor, search, batch.map(koalaFingerprintPassage)))
            .vectors,
        );
      }
      return vectors;
    },
  };
}

/** Under this the engine is refused: the known defect gives about 0,14, a sound one 1,000. */
export const KOALA_FINGERPRINT_COHERENCE_MIN = 0.98;

/**
 * The check to run before trusting a service: the same sentence alone and inside a block of
 * texts of the same length must give the same fingerprint. A known defect of the engine gives
 * wrong fingerprints exactly there (text-embeddings-inference, issue 882).
 */
export async function koalaFingerprintCoherence(model: KoalaFingerprintModel): Promise<number> {
  const sentence = "Il prezzo delle barre di ottone resta fermo fino a fine gennaio";
  const parts = sentence.split(" ");
  const block = [
    [...parts].reverse().join(" "),
    sentence,
    [...parts.slice(3), ...parts.slice(0, 3)].join(" "),
  ].map(koalaFingerprintPassage);
  const [alone] = await model.fingerprint([koalaFingerprintPassage(sentence)]);
  const together = await model.fingerprint(block);
  return koalaCosine(alone!, together[1]!);
}
