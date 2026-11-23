import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { KoalaFingerprintModel } from "@rakazo/adapters";
import { koalaCosine } from "@rakazo/core";
import type { MeasureChunk } from "./corpus.js";
import type { MeasureFingerprints, MeasureReranker } from "./search.js";

/**
 * Koala fork, misura della memoria: fingerprints for the arm «significato». A fingerprint is
 * computed once per piece and saved; a question's is computed when it is asked. Today only the
 * fake fingerprint runs. A real model needs two things, its address and its name, and both must
 * be local: search by meaning stays on the customer's machine (decision of 20/11/2026).
 */
export type MeasureLocalModel = {
  /** The service's address, for instance `http://127.0.0.1:8080`. */
  url: string;
  model: string;
  /** `tei`: Hugging Face text-embeddings-inference (`/embed`). `openai`: `/v1/embeddings`. */
  style: "tei" | "openai";
  /** What some models want in front of the text: e5 wants «query: » and «passage: ». */
  queryPrefix?: string;
  passagePrefix?: string;
};

/** Loopback, a private network, or a bare service name: never an address on the internet. */
export function measureIsLocalAddress(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  return (
    host === "localhost" ||
    host === "::1" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    !host.includes(".")
  );
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(
      `Il servizio di impronte risponde ${response.status} a ${new URL(url).pathname}`,
    );
  return (await response.json()) as T;
}

/**
 * A model that is not running now: every fingerprint must already be in the saved file. Only
 * one fingerprint service runs at a time on the test server, so the last run reads all three
 * models from what the earlier runs saved.
 */
export function measureSavedFingerprintModel(model: string): KoalaFingerprintModel {
  return {
    provider: "local",
    model,
    method: "api-key",
    fingerprint: async (texts) => {
      throw new Error(
        `${model}: ${texts.length} impronte non sono fra quelle salvate, e il servizio non è acceso.`,
      );
    },
  };
}

/** A model served on the local machine, in the shape the product gives fingerprint models. */
export function measureLocalFingerprintModel(local: MeasureLocalModel): KoalaFingerprintModel {
  if (!measureIsLocalAddress(local.url))
    throw new Error("Il servizio di impronte deve essere locale: indirizzo rifiutato.");
  const base = local.url.replace(/\/+$/, "");
  return {
    provider: "local",
    model: local.model,
    method: "api-key",
    endpoint: base,
    fingerprint: async (texts) => {
      if (local.style === "tei") return post<number[][]>(`${base}/embed`, { inputs: texts });
      const reply = await post<{ data: Array<{ index: number; embedding: number[] }> }>(
        `${base}/v1/embeddings`,
        { model: local.model, input: texts },
      );
      return [...reply.data].sort((a, b) => a.index - b.index).map((row) => row.embedding);
    },
  };
}

/** The same service as a reordering model (`/rerank` of text-embeddings-inference). */
export function measureLocalReranker(
  local: Pick<MeasureLocalModel, "url" | "model">,
): MeasureReranker {
  if (!measureIsLocalAddress(local.url))
    throw new Error("Il servizio di riordino deve essere locale: indirizzo rifiutato.");
  const base = local.url.replace(/\/+$/, "");
  return {
    model: local.model,
    scores: async (question, texts) => {
      const reply = await post<Array<{ index: number; score: number }>>(`${base}/rerank`, {
        query: question,
        texts,
      });
      const scores = new Array<number>(texts.length).fill(0);
      for (const row of reply) scores[row.index] = row.score;
      return scores;
    },
  };
}

/**
 * The check to run on every real model before measuring: the same sentence alone and inside a
 * block of texts of the same length must give the same fingerprint. A known defect of one
 * engine gives wrong fingerprints exactly there (text-embeddings-inference, issue 882).
 */
/**
 * Under this the engine is refused. The defect gives about 0,14; full weights give 1,000;
 * weights reduced to 8 bits give about 0,99, because their rounding depends a little on the
 * other texts of the block.
 */
export const MEASURE_COHERENCE_MIN = 0.98;

export async function measureFingerprintCoherence(model: KoalaFingerprintModel): Promise<number> {
  const sentence = "Il prezzo delle barre di ottone resta fermo fino a fine gennaio";
  // The same words in another order: texts of exactly the same length, as the defect needs.
  const words = sentence.split(" ");
  const same = [
    [...words].reverse().join(" "),
    sentence,
    [...words.slice(3), ...words.slice(0, 3)].join(" "),
  ];
  const [alone] = await model.fingerprint([sentence]);
  const block = await model.fingerprint(same);
  const cosine = koalaCosine(alone!, block[1]!);
  if (cosine < MEASURE_COHERENCE_MIN)
    throw new Error(
      `${model.model}: la stessa frase da sola e in blocco dà impronte diverse (coseno ${cosine.toFixed(3)}). Non si misura con questo motore.`,
    );
  return cosine;
}

const BATCH = 32;
const keyOf = (model: string, text: string) =>
  createHash("sha256").update(`${model}\n${text}`).digest("hex");

/**
 * Fingerprints of a model, saved once per piece in a file of the output folder
 * (`impronte-<model>.jsonl`): a second run reads them back and calls the model only for
 * pieces it has never seen. Without pgvector there is no table for them yet.
 */
export async function measureFingerprints(
  model: KoalaFingerprintModel,
  directory: string,
  prefixes: { query?: string; passage?: string } = {},
): Promise<MeasureFingerprints> {
  await mkdir(directory, { recursive: true });
  const file = join(directory, `impronte-${model.model.replace(/[^a-z0-9._-]+/gi, "-")}.jsonl`);
  const saved = new Map<string, number[]>();
  for (const line of (await readFile(file, "utf8").catch(() => "")).split("\n")) {
    if (!line) continue;
    const row = JSON.parse(line) as { key: string; vector: number[] };
    saved.set(row.key, row.vector);
  }
  let calls = 0;
  return {
    model: model.model,
    calls: () => {
      const made = calls;
      calls = 0;
      return made;
    },
    ofQuestion: async (question) => {
      // One call per question, as the product would make it. The measure keeps the answer, so
      // a second run of the same question does not go back to the server.
      calls++;
      const text = `${prefixes.query ?? ""}${question}`;
      const key = keyOf(model.model, text);
      const known = saved.get(key);
      if (known) return known;
      const [vector] = await model.fingerprint([text]);
      saved.set(key, vector!);
      await appendFile(file, `${JSON.stringify({ key, vector })}\n`);
      return vector!;
    },
    ofChunks: async (chunks: readonly MeasureChunk[]) => {
      const texts = chunks.map((chunk) => `${prefixes.passage ?? ""}${chunk.text}`);
      const missing = [...new Set(texts.filter((text) => !saved.has(keyOf(model.model, text))))];
      for (let start = 0; start < missing.length; start += BATCH) {
        const batch = missing.slice(start, start + BATCH);
        calls++;
        const vectors = await model.fingerprint(batch);
        const lines = batch.map((text, index) => {
          const row = { key: keyOf(model.model, text), vector: vectors[index]! };
          saved.set(row.key, row.vector);
          return JSON.stringify(row);
        });
        await appendFile(file, `${lines.join("\n")}\n`);
      }
      return new Map(
        chunks.map((chunk, index) => [chunk.id, saved.get(keyOf(model.model, texts[index]!))!]),
      );
    },
  };
}
