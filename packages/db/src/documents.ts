import { z } from 'zod';
import { assignmentDocumentSchema, companyIdSchema, documentAccessSchema, documentIdSchema, documentSearchSchema, documentVersionIdSchema } from '@koala/core';
import { checked, type DatabaseClient } from './index';
export async function listDocuments(client: DatabaseClient, input: unknown) {
  const companyId = companyIdSchema.parse(input);
  return checked(await client.from('documents').select('*, profiles!documents_uploaded_by_fkey(display_name), document_versions(id, version_number, processing_status, processing_claimed_at, failure_reason, file_name, byte_size, created_at, profiles!document_versions_created_by_fkey(display_name)), document_access(*)').eq('company_id',companyId).order('created_at',{ascending: false}));
}
export async function documentPermissions(client: DatabaseClient, input: unknown) {
  const data = documentIdSchema.parse(input);
  return z.object({read: z.boolean(),write: z.boolean(),manage: z.boolean()}).parse(checked(await client.rpc('document_permissions',{target_company: data.companyId,target_document: data.documentId})));
}
export async function changeDocumentAccess(client: DatabaseClient, input: unknown) {
  const data = documentIdSchema.extend({access: documentAccessSchema}).parse(input);
  const {error} = await client.rpc('set_document_access',{target_company: data.companyId,target_document: data.documentId,entries: data.access});
  if (error) throw error;
}
export async function changeDocumentStatus(client: DatabaseClient, input: unknown) {
  const data = documentIdSchema.extend({status: z.enum(['active','archived'])}).parse(input);
  const {error} = await client.rpc('set_document_status',{target_company: data.companyId,target_document: data.documentId,new_status: data.status});
  if (error) throw error;
}
export async function downloadDocument(client: DatabaseClient, input: unknown) {
  const data = documentVersionIdSchema.parse(input);
  const row = checked(await client.from('document_versions').select('storage_path').eq('company_id',data.companyId).eq('id',data.versionId).single());
  return checked(await client.storage.from('documents').createSignedUrl(row.storage_path,60,{download: true})).signedUrl;
}
export async function searchDocuments(client: DatabaseClient, input: unknown) {
  const data = documentSearchSchema.extend({vector: z.array(z.number().finite()).length(1024),model: z.enum(['bge-m3','deterministic-test'])}).parse(input);
  return checked(await client.rpc('search_documents',{target_company: data.companyId,query_text: data.query,query_embedding: JSON.stringify(data.vector),query_model: data.model,target_agent: data.agentId!}));
}
export async function setAgentDocument(client: DatabaseClient, input: unknown) {
  const data = assignmentDocumentSchema.parse(input);
  const {error} = await client.rpc('set_agent_document',{target_company: data.companyId,target_version: data.versionId,target_document: data.documentId,assigned: data.assigned});
  if (error) throw error;
}
