import { createHash } from 'node:crypto';
import { z } from 'zod';
import { documentMediaType, documentUploadSchema, documentVersionIdSchema, splitDocument, DOCUMENT_MAX_BYTES } from '@koala/core';
import { checked, type DatabaseClient, type Json } from '@koala/db';
import { vectorSchema, type Embeddings } from '@koala/models';
import { extractDocument } from './extract';
export type DocumentServices = Readonly<{client: DatabaseClient; writer: DatabaseClient; embeddings: Embeddings; maxBytes?: number}>;
const fileSchema = z.object({name: z.string().min(1).max(240), bytes: z.instanceof(Uint8Array)});
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function finish(services: DocumentServices, companyId: string, versionId: string, token: string | null, pieces: Json, failure: string | null) {
  // Unico uso del client privilegiato: salvare stato e indice. Mai leggere contenuti.
  const {error} = await services.writer.rpc('finish_document_processing', {target_company: companyId,target_version: versionId,token: token!,pieces,failure: failure!});
  if (error) throw error;
}
// Un solo ingresso per l'elaborazione, trasferibile al motore della fase 1.
export async function processDocumentVersion(services: DocumentServices, input: unknown): Promise<'ready' | 'failed'> {
  const {companyId,versionId} = documentVersionIdSchema.parse(input);
  const token = checked(await services.client.rpc('claim_document_processing', {target_company: companyId,target_version: versionId}));
  try {
    const version = checked(await services.client.from('document_versions').select('*').eq('company_id',companyId).eq('id',versionId).single());
    const signed = checked(await services.client.storage.from('documents').createSignedUrl(version.storage_path,60));
    const response = await fetch(signed.signedUrl,{signal: AbortSignal.timeout(30000)});
    if (!response.ok) throw new Error('Il file non è disponibile. Riprova il caricamento.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (hash(bytes) !== version.content_hash || bytes.length !== version.byte_size) throw new Error('Il file non corrisponde alla versione caricata.');
    const chunks = splitDocument(await extractDocument(bytes,version.file_name,services.maxBytes));
    const pieces = [];
    for (let start=0;start<chunks.length;start+=32) {
      const batch = chunks.slice(start,start+32);
      const vectors = await services.embeddings.embed(batch.map(chunk => chunk.content));
      if (vectors.length !== batch.length) throw new Error('Risposta di indicizzazione incompleta.');
      pieces.push(...batch.map((chunk,index) => ({...chunk,embedding: JSON.stringify(vectorSchema.parse(vectors[index])),embedding_model: services.embeddings.model,embedding_dimensions: 1024})));
    }
    await finish(services,companyId,versionId,token,pieces,null);
    return 'ready';
  } catch {
    // Messaggio leggibile, senza endpoint, chiavi o testo del documento negli errori.
    await finish(services,companyId,versionId,token,[],'Elaborazione non riuscita. Verifica il file e il servizio di indicizzazione, poi riprova. La versione precedente resta disponibile.');
    return 'failed';
  }
}
export async function uploadDocument(services: DocumentServices, input: unknown, fileInput: unknown) {
  const data = documentUploadSchema.parse(input);
  const file = fileSchema.parse(fileInput);
  const maxBytes = services.maxBytes ?? DOCUMENT_MAX_BYTES;
  const mediaType = documentMediaType(file.name,file.bytes.length,maxBytes);
  // Rifiuta scansioni, file vuoti o falsi PDF prima di creare documento e versione.
  await extractDocument(file.bytes,file.name,maxBytes);
  const versionId = checked(await services.client.rpc('reserve_document_upload', {target_company: data.companyId,target_document: data.documentId!,file_name: file.name,media_type: mediaType,byte_size: file.bytes.length,content_hash: hash(file.bytes),entries: data.access,expected_version: data.expectedVersion}));
  const version = checked(await services.client.from('document_versions').select('*').eq('company_id',data.companyId).eq('id',versionId).single());
  const upload = await services.client.storage.from('documents').upload(version.storage_path,file.bytes,{contentType: mediaType,upsert: false});
  if (upload.error) {
    await finish(services,data.companyId,versionId,null,[],'Caricamento del file non riuscito. Riprova più tardi.');
    return {...version,processing_status: 'failed' as const};
  }
  const status = await processDocumentVersion(services,{companyId: data.companyId,versionId});
  return {...version,processing_status: status};
}
