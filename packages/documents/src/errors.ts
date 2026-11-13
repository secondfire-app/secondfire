import { z } from 'zod';
// Errore con messaggio italiano già pensato per la persona: può finire nella schermata
// e nel motivo della versione fallita. Non contiene mai testo del documento.
export class DocumentError extends Error {
  override readonly name = 'DocumentError';
}
export const GENERIC_PROCESSING_FAILURE = 'Elaborazione non riuscita. Verifica il file e il servizio di indicizzazione, poi riprova. La versione precedente resta disponibile.';
export function failureReason(error: unknown): string {
  return error instanceof DocumentError ? error.message : GENERIC_PROCESSING_FAILURE;
}
// Motivo tecnico per il registro del server: nome e messaggio dell'errore, mai valori
// letti dal documento. Gli errori di schema riportano solo codici e percorsi.
export function safeReason(error: unknown): string {
  if (error instanceof z.ZodError) return `ZodError: ${error.issues.map(issue => `${issue.code}@${issue.path.join('.')}`).join(', ')}`.slice(0, 300);
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 300);
  return 'Errore sconosciuto';
}
