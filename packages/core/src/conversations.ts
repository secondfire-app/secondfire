import {z} from 'zod';
export const conversationIdSchema=z.object({companyId:z.uuid(),conversationId:z.uuid()});
export const newConversationSchema=z.object({companyId:z.uuid(),kind:z.enum(['personal','room']),title:z.string().trim().min(1).max(160),people:z.array(z.uuid()).max(100).default([]),agentId:z.uuid().nullable().default(null)})
  .refine(value=>value.kind==='room'?value.agentId===null:value.people.length===0,'Controlla persone e agente della conversazione.');
export const messageSourceSchema=z.object({version_id:z.uuid(),chunk_id:z.uuid().nullable().optional()}).strict();
export const messageSchema=conversationIdSchema.extend({body:z.string().trim().min(1).max(20000),recipientId:z.uuid().nullable().default(null),replyToId:z.uuid().nullable().default(null),calledAgents:z.array(z.uuid()).max(100).default([]),sources:z.array(messageSourceSchema).max(20).default([])});
export const memberChangeSchema=conversationIdSchema.extend({userId:z.uuid(),adding:z.boolean()});
export const agentChangeSchema=conversationIdSchema.extend({agentId:z.uuid(),adding:z.boolean()});
export const attachedTextSchema=conversationIdSchema.extend({title:z.string().trim().min(1).max(230),text:z.string().trim().min(1).max(2_000_000)});
export type PublicAgent=Readonly<{id:string;name:string;role:string}>;
export function calledAgents(body:string,agents:readonly PublicAgent[]):string[]{
  if(!agents.length)return [];
  const names=[...agents].sort((a,b)=>b.name.length-a.name.length).map(agent=>agent.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
  const pattern=new RegExp(`(?:^|\\s)@(${names.join('|')})(?=$|[\\s,;:!?.])`,'giu');
  const matches=new Set([...body.matchAll(pattern)].map(match=>match[1]!.toLocaleLowerCase('it')));
  return agents.filter(agent=>matches.has(agent.name.toLocaleLowerCase('it'))).map(agent=>agent.id);
}
export function suggestedAgents(body:string,agents:readonly PublicAgent[]):readonly PublicAgent[]{
  const query=body.match(/(?:^|\s)@([^@\n]*)$/u)?.[1];
  return query===undefined?[]:agents.filter(agent=>agent.name.toLocaleLowerCase('it').startsWith(query.toLocaleLowerCase('it')));
}
export function conversationTopic(companyId:string,userId:string):string{
  return `koala:${z.uuid().parse(companyId)}:${z.uuid().parse(userId)}`;
}
export const DOCUMENT_AUDIENCE_WARNING='Non tutti i membri possono vedere questo documento: il messaggio sarà visibile solo a chi può vederlo';
// Pagine di messaggi solo con cursore: l'ID del messaggio più vecchio già mostrato.
export const MESSAGES_PER_PAGE=100;
export const messagePageSchema=conversationIdSchema.extend({before:z.uuid().optional()}).strict();
// «Sistema» è riservato agli eventi della stanza, in qualsiasi forma di maiuscole e spazi.
export const displayNameSchema=z.string().trim().min(1).max(254).refine(name=>name.toLocaleLowerCase('it')!=='sistema','Questo nome è riservato agli eventi della stanza.');
export const SYSTEM_EVENT_LABEL='Evento della stanza';
export function messageAuthorLabel(message:Readonly<{author_type:string;author_name:string}>):string{
  return message.author_type==='system'?SYSTEM_EVENT_LABEL:message.author_name;
}
