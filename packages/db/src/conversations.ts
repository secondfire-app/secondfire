import {z} from 'zod';
import {MESSAGES_PER_PAGE,agentChangeSchema,companyIdSchema,messagePageSchema,conversationIdSchema,memberChangeSchema,messageSchema,newConversationSchema} from '@koala/core';
import {checked,type DatabaseClient} from './index';
export async function listConversations(client:DatabaseClient,input:unknown){
 // Solo attività visibile: un messaggio nascosto non sposta la stanza nei recenti.
 const rows=checked(await client.from('conversations').select('*, messages(created_at)').eq('company_id',companyIdSchema.parse(input)).order('created_at',{referencedTable:'messages',ascending:false}).limit(1,{referencedTable:'messages'}));
 const activity=(row:typeof rows[number])=>row.messages[0]?.created_at??row.updated_at;
 return [...rows].sort((left,right)=>activity(right).localeCompare(activity(left)));
}
export async function listPublishedAgents(client:DatabaseClient,input:unknown){
 return checked(await client.rpc('published_agents',{target_company:companyIdSchema.parse(input)}));
}
export async function createConversation(client:DatabaseClient,input:unknown){
 const data=newConversationSchema.parse(input);
 return checked(await client.rpc('create_conversation',{target_company:data.companyId,conversation_kind:data.kind,conversation_title:data.title,people:data.people,chosen_agent:data.agentId!}));
}
export async function conversationData(client:DatabaseClient,input:unknown){
 const data=conversationIdSchema.parse(input);
 const conversation=checked(await client.from('conversations').select('*').eq('company_id',data.companyId).eq('id',data.conversationId).single());
 const [members,agents]=await Promise.all([
  client.from('conversation_members').select('*').eq('company_id',data.companyId).eq('conversation_id',data.conversationId),
  client.from('conversation_agents').select('*').eq('company_id',data.companyId).eq('conversation_id',data.conversationId),
 ]);
 return {conversation,members:checked(members),agents:checked(agents)};
}
export async function listMessages(client:DatabaseClient,input:unknown){
 const data=messagePageSchema.parse(input);
 // La paginazione avviene dopo RLS: righe nascoste non consumano posti né rivelano conteggi.
 let query=client.from('messages').select('*, reply_to_id, message_sources(*)').eq('company_id',data.companyId).eq('conversation_id',data.conversationId);
 if(data.before){
  const cursor=await client.from('messages').select('id,created_at').eq('company_id',data.companyId).eq('conversation_id',data.conversationId).eq('id',data.before).maybeSingle();
  if(cursor.error)throw cursor.error;
  if(!cursor.data)return {messages:[],nextCursor:null};
  query=query.or(`created_at.lt."${cursor.data.created_at}",and(created_at.eq."${cursor.data.created_at}",id.lt.${cursor.data.id})`);
 }
 const messages=checked(await query.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(MESSAGES_PER_PAGE));
 return {messages,nextCursor:messages.length===MESSAGES_PER_PAGE?messages.at(-1)!.id:null};
}
export async function postMessage(client:DatabaseClient,input:unknown){
 const data=messageSchema.parse(input);
 return checked(await client.rpc('post_message',{target_company:data.companyId,target_conversation:data.conversationId,message_body:data.body,private_recipient:data.recipientId!,reply_to:data.replyToId!,called_agents:data.calledAgents,sources:data.sources}));
}
export async function deleteMessage(client:DatabaseClient,input:unknown){
 const data=z.object({companyId:z.uuid(),messageId:z.uuid()}).parse(input);
 const {error}=await client.rpc('delete_message',{target_company:data.companyId,target_message:data.messageId});if(error)throw error;
}
export async function changeConversationMember(client:DatabaseClient,input:unknown){
 const data=memberChangeSchema.parse(input);
 const {error}=await client.rpc('change_conversation_member',{target_company:data.companyId,target_conversation:data.conversationId,person:data.userId,adding:data.adding});if(error)throw error;
}
export async function changeConversationAgent(client:DatabaseClient,input:unknown){
 const data=agentChangeSchema.parse(input);
 const {error}=await client.rpc('change_conversation_agent',{target_company:data.companyId,target_conversation:data.conversationId,target_agent:data.agentId,adding:data.adding});if(error)throw error;
}
export async function previewConversationMember(client:DatabaseClient,input:unknown){
 const data=conversationIdSchema.extend({userId:z.uuid()}).parse(input);
 return checked(await client.rpc('preview_conversation_member',{target_company:data.companyId,target_conversation:data.conversationId,person:data.userId}));
}
export async function conversationDocumentAudience(client:DatabaseClient,input:unknown){
 const data=conversationIdSchema.extend({documentId:z.uuid()}).parse(input);
 return checked(await client.rpc('conversation_document_audience',{target_company:data.companyId,target_conversation:data.conversationId,target_document:data.documentId}));
}
export async function choosePersonalAgent(client:DatabaseClient,input:unknown){
 const data=conversationIdSchema.extend({agentId:z.uuid().nullable()}).parse(input);
 const {error}=await client.rpc('choose_personal_agent',{target_company:data.companyId,target_conversation:data.conversationId,target_agent:data.agentId!});if(error)throw error;
}
