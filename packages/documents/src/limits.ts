import { z } from 'zod';
// Limiti dell'estrazione. Il PDF viene letto in un processo separato con memoria e tempo massimi.
export const DEFAULT_DOCUMENT_LIMITS = Object.freeze({maxPages: 500, maxTextChars: 2_000_000, timeoutMs: 20_000, memoryMb: 256});
export const documentLimitsSchema = z.object({
  maxPages: z.number().int().min(1).max(5000),
  maxTextChars: z.number().int().min(1).max(20_000_000),
  timeoutMs: z.number().int().min(1).max(300_000),
  memoryMb: z.number().int().min(32).max(4096),
});
export type DocumentLimits = z.infer<typeof documentLimitsSchema>;
export function documentLimits(overrides: Partial<DocumentLimits> = {}): DocumentLimits {
  return documentLimitsSchema.parse({...DEFAULT_DOCUMENT_LIMITS, ...overrides});
}
