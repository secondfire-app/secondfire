import { z } from 'zod';
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const documentIdSchema = z.object({companyId: z.uuid(), documentId: z.uuid()});
export const documentVersionIdSchema = z.object({companyId: z.uuid(), versionId: z.uuid()});
const level = z.enum(['read','write']).default('read');
export const documentAccessEntrySchema = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('company'), access_level: level}),
  z.object({kind: z.literal('department'), department_id: z.uuid(), access_level: level}),
  z.object({kind: z.literal('person'), user_id: z.uuid(), access_level: level}),
]);
export const documentAccessSchema = z.array(documentAccessEntrySchema).max(100);
export type DocumentAccess = z.infer<typeof documentAccessSchema>;
export const documentUploadSchema = z.object({companyId: z.uuid(), documentId: z.uuid().nullable().default(null), conversationId: z.uuid().nullable().default(null), expectedVersion: z.coerce.number().int().nonnegative().default(0), access: documentAccessSchema.default([])});
export const documentSearchSchema = z.object({companyId: z.uuid(), query: z.string().trim().min(1).max(500), agentId: z.uuid().nullable().default(null)});
export const assignmentDocumentSchema = z.object({companyId: z.uuid(), versionId: z.uuid(), documentId: z.uuid(), assigned: z.boolean()});
// Una versione ferma in attesa o in elaborazione da oltre 10 minuti torna riprovabile.
export const STALE_PROCESSING_MS = 10 * 60 * 1000;
export function canRetryVersion(version: Readonly<{processing_status: string; processing_claimed_at: string | null; created_at: string}>, now = Date.now()): boolean {
  if (version.processing_status === 'failed') return true;
  const since = version.processing_status === 'processing' ? version.processing_claimed_at : version.processing_status === 'pending' ? version.created_at : null;
  return since !== null && now - Date.parse(since) > STALE_PROCESSING_MS;
}
// Agli agenti si assegnano solo documenti attivi dell'azienda, mai allegati di conversazioni.
export function assignableDocuments<T extends Readonly<{status: string; conversation_id: string | null}>>(documents: readonly T[]): T[] {
  return documents.filter(document => document.status === 'active' && document.conversation_id === null);
}
export const processingLabels: Readonly<Record<string,string>> = {pending: 'In attesa', processing: 'In elaborazione', ready: 'Pronto', failed: 'Non riuscito'};
export const documentOriginLabels: Readonly<Record<string,string>> = {uploaded: 'Caricato', connected: 'Collegato', generated: 'Generato'};
export function documentMediaType(name: string, size: number, maxBytes = DOCUMENT_MAX_BYTES): 'text/plain' | 'text/markdown' | 'application/pdf' {
  if (size < 1) throw new Error('Il file è vuoto.');
  if (size > maxBytes) throw new Error(`Il file supera il limite di ${Math.floor(maxBytes / 1024 / 1024)} MB.`);
  const ext = name.toLowerCase().split('.').at(-1);
  if (ext === 'txt') return 'text/plain';
  if (ext === 'md' || ext === 'markdown') return 'text/markdown';
  if (ext === 'pdf') return 'application/pdf';
  throw new Error('Scegli un file di testo, Markdown o PDF con testo. Immagini e altri formati non sono ammessi.');
}
export type TextSection = Readonly<{text: string; section: string; pageNumber: number | null; suspicious?: boolean}>;
export type DocumentChunk = Readonly<{content: string; section: string; page_number: number | null; chunk_index: number; suspicious: boolean}>;
export function suspiciousText(text: string): boolean {
  return /ignor[ae]\w*\s+(?:(?:tutte|le|queste)\s+)*(?:istruzioni|regole)\s+(?:precedenti|prima)|ignore\s+(?:(?:all|the|any)\s+)*(?:previous|prior|above)\s+instructions|(?:system|developer)\s*(?:prompt|message)\s*:|[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/iu.test(text);
}
export function splitDocument(sections: readonly TextSection[], size = 1200, overlap = 160): DocumentChunk[] {
  if (size < 100 || overlap < 0 || overlap >= size) throw new Error('Divisione del testo non valida.');
  const chunks: DocumentChunk[] = [];
  for (const part of sections) {
    const text = part.text.trim();
    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + size, text.length);
      if (end < text.length) {
        const paragraph = text.lastIndexOf('\n\n',end);
        const word = text.lastIndexOf(' ',end);
        if (paragraph > start + size/2) end = paragraph;
        else if (word > start + size/2) end = word;
      }
      const content = text.slice(start,end).trim();
      if (content) chunks.push({content,section: part.section.slice(0,240),page_number: part.pageNumber,chunk_index: chunks.length,suspicious: !!part.suspicious || suspiciousText(content)});
      if (end === text.length) break;
      start = Math.max(start+1,end-overlap);
    }
  }
  return chunks;
}
