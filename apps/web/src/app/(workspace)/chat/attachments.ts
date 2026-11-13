'use server';
import {revalidatePath} from 'next/cache';
import {attachedTextSchema,conversationIdSchema,documentMediaType} from '@koala/core';
import {conversationData,postMessage} from '@koala/db';
import {safeReason,uploadDocument} from '@koala/documents';
import type {FormState} from '@/components/action-form';
import {requireUser} from '@/lib/session';
import {adminClient} from '@/lib/admin';
import {documentConfiguration,documentEmbeddings,documentError} from '@/lib/documents';
export async function attach(_state:FormState,form:FormData):Promise<FormState>{
 const {client}=await requireUser(true);
 try{
  const data=conversationIdSchema.parse(Object.fromEntries(form));
  await conversationData(client,data);
  let file:{name:string;bytes:Uint8Array};let message='File allegato.';
  if(form.get('mode')==='text'){
   const note=attachedTextSchema.parse(Object.fromEntries(form));file={name:`${note.title}.txt`,bytes:new TextEncoder().encode(note.text)};message=`Testo allegato: ${note.title}\n${note.text.slice(0,19500)}`;
  }else{
   const input=form.get('file');if(!(input instanceof File))return {error:'Scegli un file da allegare.'};
   documentMediaType(input.name,input.size,documentConfiguration().maxBytes);
   file={name:input.name,bytes:new Uint8Array(await input.arrayBuffer())};
  }
  const version=await uploadDocument({client,writer:adminClient(),embeddings:documentEmbeddings(),...documentConfiguration()},data,file);
  await postMessage(client,{...data,body:message,sources:[{version_id:version.id}]});
  revalidatePath('/chat','layout');revalidatePath('/stanze','layout');revalidatePath('/documenti');
  return version.processing_status==='ready'?{success:'Allegato disponibile nella conversazione.'}:{error:'File salvato, ma elaborazione non riuscita. Apri il documento per riprovare.'};
 }catch(error){console.error('conversation_attachment_failed',{reason:safeReason(error)});return {error:documentError(error)};}
}
