import { z } from 'zod';
export const EMBEDDING_DIMENSIONS = 1024;
export const vectorSchema = z.array(z.number().finite()).length(EMBEDDING_DIMENSIONS).refine(values => values.some(value => value !== 0), 'Vettore vuoto.');
export interface Embeddings {
  readonly model: 'bge-m3' | 'deterministic-test';
  embed(input: readonly string[]): Promise<number[][]>;
}
const inputSchema = z.array(z.string().min(1).max(10000)).min(1).max(64);
export const embeddingConfigSchema = z.object({baseUrl: z.url(), apiKey: z.string(), model: z.literal('bge-m3').default('bge-m3')});
export function openAIEmbeddings(configuration: unknown, request: typeof fetch = fetch): Embeddings {
  const config = embeddingConfigSchema.parse(configuration);
  return {model: config.model, async embed(input) {
    const texts = inputSchema.parse(input);
    const response = await request(`${config.baseUrl.replace(/\/$/, '')}/embeddings`, {
      method: 'POST', headers: {'Content-Type': 'application/json', ...(config.apiKey ? {Authorization: `Bearer ${config.apiKey}`} : {})},
      body: JSON.stringify({model: config.model, input: texts, encoding_format: 'float'}), signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error('Indicizzazione non disponibile. Riprova più tardi.');
    const result = z.object({data: z.array(z.object({index: z.number().int().nonnegative(), embedding: vectorSchema})).length(texts.length)}).parse(await response.json());
    const sorted = [...result.data].sort((a,b) => a.index-b.index);
    if (sorted.some((entry,index) => entry.index !== index)) throw new Error('Risposta di indicizzazione non valida.');
    return sorted.map(entry => entry.embedding);
  }};
}
// Sostituto di prova: nessuna rete, parole uguali producono componenti uguali.
// Il nome distinto impedisce di cercare con vettori di modelli diversi.
export function deterministicEmbeddings(): Embeddings {
  return {model: 'deterministic-test', async embed(input) {
    return inputSchema.parse(input).map(text => {
      const vector = Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ['vuoto']) {
        let hash = 2166136261;
        for (const char of word) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
        const index = (hash >>> 0) % EMBEDDING_DIMENSIONS;
        vector[index] = vector[index]! + 1;
      }
      const length = Math.hypot(...vector);
      return vector.map(value => value / length);
    });
  }};
}
export * from './text-contract';
export * from './text';
export * from './deterministic-text';
