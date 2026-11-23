/**
 * Koala fork, memoria: fingerprint components the owner has approved, as «provider/model».
 * The only switch of search by meaning: a model enters here after a measure with real
 * fingerprints and the owner's yes.
 *
 * - `local/intfloat/multilingual-e5-base` (MIT), approved by the owner on 23/11/2026 («Puoi
 *   andare avanti») after the measure of part 2: the right source in the first 5 results goes
 *   from 52% (50%) by words to 68% (69%) by meaning. It runs on the installation's own server,
 *   with no way out to the internet (docs/koala/memoria/2026-11-23-misura-parte-2-rapporto.md).
 */
export const KOALA_APPROVED_FINGERPRINT_MODELS: readonly string[] = [
  "local/intfloat/multilingual-e5-base",
];

export function koalaFingerprintModelApproved(provider: string, model: string): boolean {
  return KOALA_APPROVED_FINGERPRINT_MODELS.includes(`${provider}/${model}`);
}
