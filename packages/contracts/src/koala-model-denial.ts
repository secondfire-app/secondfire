/**
 * Koala fork (20/11/2026): Koala Gateway's refusals of the model itself, as opposed to a refusal
 * for a data level, a missing identity or a loop. The decision log keeps the short reason; the
 * message the person reads starts with «Koala Gateway: <reason>.» and goes on in plain Italian
 * with the model, why, and what to choose instead.
 */
export const KOALA_MODEL_DENIAL_REASONS = [
  "fuori catalogo",
  "ID escluso",
  "fornitore o metodo non ammesso",
  "destinatario fuori catalogo",
] as const;
export type KoalaModelDenialReason = (typeof KOALA_MODEL_DENIAL_REASONS)[number];

export function isKoalaModelDenialReason(reason: string): reason is KoalaModelDenialReason {
  return (KOALA_MODEL_DENIAL_REASONS as readonly string[]).includes(reason);
}

/** The explanation after «Koala Gateway: <reason>.» in a refusal of a model, if it has one. */
export function koalaModelDenialText(message: string): string | undefined {
  const text = message.trim();
  for (const reason of KOALA_MODEL_DENIAL_REASONS) {
    const head = `Koala Gateway: ${reason}.`;
    if (text.startsWith(head)) return text.slice(head.length).trim() || undefined;
  }
  return undefined;
}
