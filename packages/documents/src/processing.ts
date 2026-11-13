import { createHash } from 'node:crypto';
import { z } from 'zod';
import { documentVersionIdSchema, splitDocument, type TextSection } from '@koala/core';
import { checked, type DatabaseClient, type Json } from '@koala/db';
import { vectorSchema, type Embeddings } from '@koala/models';
import { DocumentError, failureReason, safeReason } from './errors';
import { extractDocument } from './extract';
import type { DocumentLimits } from './limits';
export type DocumentServices = Readonly<{client: DatabaseClient; writer: DatabaseClient; embeddings: Embeddings; maxBytes?: number; limits?: Partial<DocumentLimits>}>;
type Version = Readonly<{id: string; storage_path: string; content_hash: string; byte_size: number; file_name: string}>;
export const processingSchema = documentVersionIdSchema.extend({attempt: z.enum(['upload','retry']).default('retry')});
export const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
// Il client privilegiato salva stato e indice, prende in carico e rimuove file non validi.
// Non legge mai versioni, pezzi o file per conto di una persona.
export async function finish(services: DocumentServices, companyId: string, versionId: string, token: string | null, pieces: Json, failure: string | null) {
  const {error} = await services.writer.rpc('finish_document_processing', {target_company: companyId,target_version: versionId,token: token!,pieces,failure: failure!});
  if (error) throw error;
}
export async function discardFile(services: DocumentServices, version: Version) {
  const {error} = await services.writer.storage.from('documents').remove([version.storage_path]);
  if (error) console.error('document_file_cleanup_failed', {versionId: version.id, reason: safeReason(error)});
}
// Il diritto di aggiornare si verifica con la sessione della persona; poi il server prende in carico.
async function claim(services: DocumentServices, companyId: string, versionId: string, retrying: boolean) {
  const actor = checked(await services.client.rpc('document_processing_actor', {target_company: companyId,target_version: versionId}));
  return checked(await services.writer.rpc('claim_document_processing', {target_company: companyId,target_version: versionId,actor,retrying}));
}
async function download(services: DocumentServices, version: Version) {
  const signed = await services.client.storage.from('documents').createSignedUrl(version.storage_path,60);
  if (signed.error || !signed.data) throw new DocumentError('Il file non è disponibile. Caricalo di nuovo.');
  const response = await fetch(signed.data.signedUrl,{signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw new DocumentError('Il file non è disponibile. Caricalo di nuovo.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== version.byte_size || hash(bytes) !== version.content_hash) {
    await discardFile(services,version);
    throw new DocumentError('Il file non corrisponde alla versione caricata. Caricalo di nuovo.');
  }
  return bytes;
}
async function embed(embeddings: Embeddings, sections: readonly TextSection[], heartbeat: () => Promise<void>) {
  const chunks = splitDocument(sections);
  const pieces = [];
  for (let start=0;start<chunks.length;start+=32) {
    await heartbeat();
    const batch = chunks.slice(start,start+32);
    const vectors = await embeddings.embed(batch.map(chunk => chunk.content));
    await heartbeat();
    if (vectors.length !== batch.length) throw new DocumentError('Risposta di indicizzazione incompleta.');
    pieces.push(...batch.map((chunk,index) => ({...chunk,embedding: JSON.stringify(vectorSchema.parse(vectors[index])),embedding_model: embeddings.model,embedding_dimensions: 1024})));
  }
  return pieces;
}
// Un solo percorso di elaborazione. Con le sezioni già estratte al caricamento, il PDF
// non viene letto una seconda volta: si verifica solo che il file salvato sia lo stesso.
export async function runProcessing(services: DocumentServices, input: unknown, sections?: readonly TextSection[]): Promise<'ready' | 'failed'> {
  const {companyId,versionId,attempt} = processingSchema.parse(input);
  const token = await claim(services,companyId,versionId,attempt === 'retry');
  try {
    const version = checked(await services.client.from('document_versions').select('*').eq('company_id',companyId).eq('id',versionId).single());
    const bytes = await download(services,version);
    const parts = sections ?? await extractDocument(bytes,version.file_name,{maxBytes: services.maxBytes,limits: services.limits});
    await finish(services,companyId,versionId,token,await embed(services.embeddings,parts,async () => {
      const {error} = await services.writer.rpc('heartbeat_document_processing',{target_company:companyId,target_version:versionId,token});
      if (error) throw error;
    }),null);
    return 'ready';
  } catch (error) {
    // Nel registro del server solo nome e messaggio dell'errore, mai il testo del documento.
    console.error('document_processing_failed', {versionId, reason: safeReason(error)});
    await finish(services,companyId,versionId,token,[],failureReason(error));
    return 'failed';
  }
}
