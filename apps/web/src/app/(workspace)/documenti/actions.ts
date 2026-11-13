'use server';
import {revalidatePath} from 'next/cache';
import {redirect} from 'next/navigation';
import {documentMediaType} from '@koala/core';
import {changeDocumentAccess,changeDocumentStatus} from '@koala/db';
import {uploadDocument,processDocumentVersion} from '@koala/documents';
import type {FormState} from '@/components/action-form';
import {requireUser} from '@/lib/session';
import {adminClient} from '@/lib/admin';
import {accessFromForm,documentConfiguration,documentEmbeddings,documentError} from '@/lib/documents';
export async function upload(_state:FormState,form:FormData):Promise<FormState> {
  const {client}=await requireUser(true);
  let documentId:string;
  try {
    const file=form.get('file');
    if(!(file instanceof File)) return {error:'Scegli un file da caricare.'};
    const config=documentConfiguration();
    documentMediaType(file.name,file.size,config.maxBytes);
    const result=await uploadDocument({client,writer:adminClient(),embeddings:documentEmbeddings(),...config},
      {companyId:form.get('companyId'),documentId:form.get('documentId')||null,expectedVersion:form.get('expectedVersion')||0,access:form.has('documentId')?[]:accessFromForm(form)},
      {name:file.name,bytes:new Uint8Array(await file.arrayBuffer())});
    documentId=result.document_id;
  } catch(error) {return {error:documentError(error)};}
  revalidatePath('/documenti');
  redirect(`/documenti?id=${documentId}`);
}
export async function retry(_state:FormState,form:FormData):Promise<FormState> {
  const {client}=await requireUser(true);
  try {
    // Solo nuovi tentativi: il primo tentativo appartiene al caricamento.
    const status=await processDocumentVersion({client,writer:adminClient(),embeddings:documentEmbeddings(),...documentConfiguration()},{companyId:form.get('companyId'),versionId:form.get('versionId'),attempt:'retry'});
    revalidatePath('/documenti');
    return status==='ready'?{success:'Documento pronto per la ricerca.'}:{error:'Elaborazione non riuscita. La versione precedente resta disponibile.'};
  } catch(error) {return {error:documentError(error)};}
}
export async function editAccess(_state:FormState,form:FormData):Promise<FormState> {
  const {client}=await requireUser(true);
  try {await changeDocumentAccess(client,{...Object.fromEntries(form),access:accessFromForm(form)});revalidatePath('/documenti');return {success:'Accesso aggiornato e registrato.'};}
  catch(error){return {error:documentError(error)};}
}
export async function archive(_state:FormState,form:FormData):Promise<FormState> {
  const {client}=await requireUser(true);
  try {await changeDocumentStatus(client,Object.fromEntries(form));revalidatePath('/documenti');return {success:'Stato aggiornato.'};}
  catch(error){return {error:documentError(error)};}
}
