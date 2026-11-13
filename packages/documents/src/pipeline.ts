import { z } from 'zod';
import { documentMediaType, documentUploadSchema, DOCUMENT_MAX_BYTES } from '@koala/core';
import { checked } from '@koala/db';
import { failureReason } from './errors';
import { extractDocument } from './extract';
import { discardFile, finish, hash, runProcessing, type DocumentServices } from './processing';
export type { DocumentServices } from './processing';
const fileSchema = z.object({name: z.string().min(1).max(240), bytes: z.instanceof(Uint8Array)});
// Un solo ingresso per l'elaborazione, trasferibile al motore della fase 1.
// `attempt: 'retry'` (predefinito) riprova versioni fallite o ferme da oltre 10 minuti;
// `attempt: 'upload'` avvia il primo tentativo sulla versione in attesa di chi l'ha caricata.
export function processDocumentVersion(services: DocumentServices, input: unknown): Promise<'ready' | 'failed'> {
  return runProcessing(services,input);
}
export async function uploadDocument(services: DocumentServices, input: unknown, fileInput: unknown) {
  const data = documentUploadSchema.parse(input);
  const file = fileSchema.parse(fileInput);
  const maxBytes = services.maxBytes ?? DOCUMENT_MAX_BYTES;
  const mediaType = documentMediaType(file.name,file.bytes.length,maxBytes);
  const versionId = checked(await services.client.rpc('reserve_document_upload', {target_company: data.companyId,target_document: data.documentId!,file_name: file.name,media_type: mediaType,byte_size: file.bytes.length,content_hash: hash(file.bytes),entries: data.access,expected_version: data.expectedVersion,target_conversation:data.conversationId!}));
  const version = checked(await services.client.from('document_versions').select('*').eq('company_id',data.companyId).eq('id',versionId).single());
  // Unica estrazione del caricamento: rifiuta scansioni, file vuoti o falsi PDF.
  // La prenotazione ora precede l'estrazione: appartenenza, diritti e limite sono già verificati.
  let sections;
  try { sections = await extractDocument(file.bytes,file.name,{maxBytes,limits: services.limits}); }
  catch (error) {
    await finish(services,data.companyId,versionId,null,[],failureReason(error));
    throw error;
  }
  const upload = await services.client.storage.from('documents').upload(version.storage_path,file.bytes,{contentType: mediaType,upsert: false});
  if (upload.error) {
    await discardFile(services,version);
    await finish(services,data.companyId,versionId,null,[],'Caricamento del file non riuscito. Riprova più tardi.');
    return {...version,processing_status: 'failed' as const};
  }
  const status = await runProcessing(services,{companyId: data.companyId,versionId,attempt: 'upload'},sections);
  return {...version,processing_status: status};
}
