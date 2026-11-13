'use server';
import {revalidatePath} from 'next/cache';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {calledAgents,DOCUMENT_AUDIENCE_WARNING,messageSchema,userMessage} from '@koala/core';
import {conversationData,listPublishedAgents,changeConversationAgent,changeConversationMember,choosePersonalAgent,conversationDocumentAudience,createConversation,deleteMessage,postMessage,previewConversationMember} from '@koala/db';
import {safeReason} from '@koala/documents';
import type {FormState} from '@/components/action-form';
import {requireUser} from '@/lib/session';
const scope=(form:FormData)=>({companyId:form.get('companyId'),conversationId:form.get('conversationId')});
function failure(error:unknown):FormState{
 console.error('conversation_action_failed',{reason:safeReason(error)});
 return {error:error instanceof z.ZodError?'Controlla il messaggio e le persone scelte.':userMessage(error)};
}
function refresh(){revalidatePath('/chat','layout');revalidatePath('/stanze','layout');}
export async function sendMessage(_state:FormState,form:FormData):Promise<FormState>{
 const {client}=await requireUser(true);let destination:string|null=null;let created=false;
 try{
  const companyId=z.uuid().parse(form.get('companyId'));
  const body=z.string().trim().min(1).max(20000).parse(form.get('body'));
  let conversationId=z.uuid().nullable().parse(form.get('conversationId')||null);
  if(!conversationId){
   conversationId=await createConversation(client,{companyId,kind:'personal',title:body.slice(0,100),agentId:form.get('agentId')||null});
   destination=`/chat/${conversationId}`;created=true;
  }
  const conversation=await conversationData(client,{companyId,conversationId});
  const published=await listPublishedAgents(client,companyId);
  const called=calledAgents(body,published.filter(agent=>conversation.agents.some(row=>row.agent_id===agent.id)));
  const versionId=z.uuid().nullable().parse(form.get('sourceVersion')||null);
  if(versionId){
   const source=await client.from('document_versions').select('document_id').eq('company_id',companyId).eq('id',versionId).single();
   if(source.error||!source.data) throw source.error??new Error('Fonte non disponibile');
   const visible=await conversationDocumentAudience(client,{companyId,conversationId,documentId:source.data.document_id});
   if(!visible&&form.get('acknowledged')!=='on')return {error:DOCUMENT_AUDIENCE_WARNING};
  }
  const messageId=await postMessage(client,messageSchema.parse({companyId,conversationId,body,recipientId:form.get('recipientId')||null,calledAgents:called,sources:versionId?[{version_id:versionId}]:[]}));
  destination=`/${conversation.conversation.kind==='room'?'stanze':'chat'}/${conversationId}?rispondi=${messageId}`;
 }catch(error){return failure(error);}
 refresh();if(destination&&created)redirect(destination);return {success:'Messaggio inviato.',responsePath:destination??undefined};
}
export async function createRoom(_state:FormState,form:FormData):Promise<FormState>{
 const {client}=await requireUser(true);let id:string;
 try{id=await createConversation(client,{companyId:form.get('companyId'),kind:'room',title:form.get('title'),people:form.getAll('person')});}
 catch(error){return failure(error);}
 refresh();redirect(`/stanze/${id}`);
}
export async function previewPerson(form:FormData){
 const {client}=await requireUser(true);
 try{return {count:await previewConversationMember(client,{...scope(form),userId:form.get('userId')})};}catch(error){return failure(error);}
}
export async function sourceAudience(form:FormData){
 const {client}=await requireUser(true);
 try{return {visible:await conversationDocumentAudience(client,{...scope(form),documentId:form.get('documentId')})};}catch(error){return failure(error);}
}
export async function memberAction(_state:FormState,form:FormData):Promise<FormState>{
 const {client}=await requireUser(true);const adding=form.get('adding')==='true';
 try{await changeConversationMember(client,{...scope(form),userId:form.get('userId'),adding});refresh();return {success:adding?'Persona aggiunta.':'Persona uscita dalla stanza.'};}catch(error){return failure(error);}
}
export async function agentAction(_state:FormState,form:FormData):Promise<FormState>{
 const {client}=await requireUser(true);
 try{await changeConversationAgent(client,{...scope(form),agentId:form.get('agentId'),adding:form.get('adding')==='true'});refresh();return {success:'Agenti della stanza aggiornati.'};}catch(error){return failure(error);}
}
export async function personalAgentAction(_state:FormState,form:FormData):Promise<FormState>{
 const {client}=await requireUser(true);
 try{await choosePersonalAgent(client,{...scope(form),agentId:form.get('agentId')||null});refresh();return {success:'Agente scelto.'};}catch(error){return failure(error);}
}
export async function removeMessage(_state:FormState,form:FormData):Promise<FormState>{
 const {client}=await requireUser(true);
 try{await deleteMessage(client,{companyId:form.get('companyId'),messageId:form.get('messageId')});refresh();return {success:'Messaggio cancellato.'};}catch(error){return failure(error);}
}
