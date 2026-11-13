import 'server-only';
import { z } from 'zod';
import { DOCUMENT_MAX_BYTES, documentAccessSchema, userMessage } from '@koala/core';
import { DocumentError, safeReason } from '@koala/documents';
import { deterministicEmbeddings, openAIEmbeddings } from '@koala/models';
export function documentConfiguration() {
  return z.object({maxBytes:z.coerce.number().int().min(1).max(DOCUMENT_MAX_BYTES)}).parse({maxBytes:process.env.DOCUMENT_MAX_BYTES??DOCUMENT_MAX_BYTES});
}
export function documentEmbeddings() {
  if (process.env.KOALA_TEST_EMBEDDINGS === '1' && process.env.NODE_ENV !== 'production') return deterministicEmbeddings();
  return openAIEmbeddings({baseUrl:process.env.EMBEDDING_BASE_URL??'http://127.0.0.1:11434/v1',apiKey:process.env.EMBEDDING_API_KEY??'',model:'bge-m3'});
}
export function accessFromForm(form: FormData) {
  const mode=form.get('audience');
  if(mode==='company') return documentAccessSchema.parse([{kind:'company',access_level:form.get('write-company')==='on'?'write':'read'}]);
  if(mode==='selected') return documentAccessSchema.parse([
    ...form.getAll('department').map(id=>({kind:'department',department_id:id,access_level:form.get(`write-department-${id}`)==='on'?'write':'read'})),
    ...form.getAll('person').map(id=>({kind:'person',user_id:id,access_level:form.get(`write-person-${id}`)==='on'?'write':'read'})),
  ]);
  if(mode==='self') return [];
  throw new Error('Scegli chi può vedere il documento.');
}
export function documentError(error: unknown) {
  console.error('document_action_failed',{reason:safeReason(error)});
  if(error instanceof z.ZodError) return 'Controlla file, accesso e dati inseriti.';
  if(error instanceof DocumentError) return error.message;
  if(error instanceof Error && /^(Il file|Il PDF|Il testo|Il documento|Scegli|Indicizzazione)/.test(error.message)) return error.message;
  return userMessage(error);
}
