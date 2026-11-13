import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {messageAuthorLabel,processingLabels} from '@koala/core';
import {companyData,conversationData,listConversations,listDocuments,listMessages,listPublishedAgents} from '@koala/db';
import {activeCompany} from '@/lib/session';
import {ActionForm} from '@/components/action-form';
import {agentAction,memberAction,personalAgentAction,removeMessage} from '@/app/(workspace)/chat/actions';
import {AttachmentForms} from './attachments';
import {Composer} from './composer';
import {MemberPicker} from './member-picker';
import {RecentConversations} from './recent';
export async function ConversationPage({id,kind,before}:{id:string;kind:'personal'|'room';before?:string}){
 const parsed=z.uuid().safeParse(id),cursor=z.uuid().optional().safeParse(before);
 if(!parsed.success||!cursor.success)notFound();
 const {client,active,user}=await activeCompany();if(!active)notFound();const scope={companyId:active.company_id,conversationId:id};
 const available=await client.from('conversations').select('id').eq('company_id',scope.companyId).eq('id',id).eq('kind',kind).maybeSingle();
 if(available.error)throw available.error;if(!available.data)notFound();
 const [data,{messages,nextCursor},options,agents,documents,recent]=await Promise.all([conversationData(client,scope),listMessages(client,{...scope,before:cursor.data}),companyData(client,scope.companyId),listPublishedAgents(client,scope.companyId),listDocuments(client,scope.companyId),listConversations(client,scope.companyId)]);
 const people=options.people.map(p=>({id:p.user_id,name:p.profiles.display_name}));const members=people.filter(p=>data.members.some(m=>m.user_id===p.id));
 const roomAgents=agents.filter(a=>data.agents.some(row=>row.agent_id===a.id));const memberAgents=kind==='room'?roomAgents:agents.filter(a=>a.id===data.conversation.personal_agent_id);
 const files=documents.filter(d=>d.conversation_id===id);const sources=documents.flatMap(d=>d.document_versions.map(v=>({documentId:d.id,versionId:v.id,title:d.title,version:v.version_number})));
 const canRemove=data.conversation.created_by===user.id||active.role==='owner';const path=`/${kind==='room'?'stanze':'chat'}/${id}`;
 const fields=<><input type="hidden" name="companyId" value={scope.companyId}/><input type="hidden" name="conversationId" value={id}/></>;
 return <div className="conversation-columns"><section className="conversation-main stack">
  <header className="page-heading"><div><h1>{data.conversation.title}</h1><p className="muted">{kind==='room'?'Stanza condivisa. Gli allegati sono visibili ai membri attuali.':memberAgents.length?`Chat personale con ${memberAgents[0]?.name}`:'Chat personale'}</p></div></header>
  {kind==='personal'&&<p className="notice">Questa chat è tua: non è condivisa con i colleghi</p>}
  {!messages.length&&<p className="muted">Nessun messaggio. Comincia a scrivere qui sotto.</p>}
  {nextCursor&&<Link href={`${path}?prima=${nextCursor}`}>Mostra i messaggi precedenti</Link>}{cursor.data&&<Link href={path}>Torna ai messaggi più recenti</Link>}
  <ol className="messages" aria-label="Messaggi">{[...messages].reverse().map(message=><li key={message.id} className={`message ${message.author_type==='system'?'system-message':''} ${message.visibility==='private'?'private-message':''}`}>
   {message.visibility==='private'&&<p className="eyebrow">Messaggio privato, visibile solo ad autore e destinatario</p>}
   <div className="row"><strong>{messageAuthorLabel(message)}</strong><time className="small muted" dateTime={message.created_at}>{new Date(message.created_at).toLocaleString('it-IT',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</time></div>
   <p className="message-text">{message.deleted_at?'Messaggio cancellato':message.body}</p>
   {!message.deleted_at&&message.message_sources.map(source=>{const file=documents.find(d=>d.id===source.document_id),version=file?.document_versions.find(v=>v.id===source.version_id);return <Link className="message-source" key={source.id} href={`/documenti?id=${source.document_id}`}><span aria-hidden="true">▤</span>{file?.title??'Documento'}, versione {version?.version_number??''}{source.chunk_id?' con passaggio citato':''}</Link>;})}
   {!message.deleted_at&&message.called_agent_names.map((name,index)=><p className="small muted" key={`${message.id}-${index}`}>{name} risponderà quando le risposte degli agenti saranno attive</p>)}
   {!message.deleted_at&&message.author_id===user.id&&message.author_type==='person'&&<ActionForm className="message-delete" action={removeMessage} submit="Cancella messaggio"><input type="hidden" name="companyId" value={scope.companyId}/><input type="hidden" name="messageId" value={message.id}/></ActionForm>}
  </li>)}</ol>
  <Composer companyId={scope.companyId} conversationId={id} agents={memberAgents} sources={sources} people={kind==='room'?members.filter(p=>p.id!==user.id):[]}/>
 </section><aside className="conversation-panel panel stack">
  {kind==='room'?<><h2>Nella stanza</h2><p className="small muted">{members.length} {members.length===1?'persona':'persone'} e {roomAgents.length} {roomAgents.length===1?'agente':'agenti'}</p><h3 className="eyebrow">Persone</h3>
   <ul className="team-list">{members.map(p=><li key={p.id}><span className="avatar" aria-hidden="true">{p.name.slice(0,1)}</span><div className="stack-small"><span>{p.name}{p.id===user.id?', tu':''}</span>{(canRemove||p.id===user.id)&&<ActionForm action={memberAction} submit={p.id===user.id?'Esci dalla stanza':'Togli persona'}>{fields}<input type="hidden" name="userId" value={p.id}/><input type="hidden" name="adding" value="false"/></ActionForm>}</div></li>)}</ul>
   <MemberPicker companyId={scope.companyId} conversationId={id} people={people.filter(p=>!members.some(m=>m.id===p.id))}/>
   <h3 className="eyebrow">Agenti</h3><ul className="team-list">{roomAgents.map(a=><li key={a.id}><span className="avatar" aria-hidden="true">{a.name.slice(0,1)}</span><div><strong>{a.name}</strong><p className="small muted">{a.role}, risponde quando lo chiami</p>{canRemove&&<ActionForm action={agentAction} submit="Togli agente">{fields}<input type="hidden" name="agentId" value={a.id}/><input type="hidden" name="adding" value="false"/></ActionForm>}</div></li>)}</ul>
   <details><summary>Aggiungi un agente</summary><ActionForm action={agentAction} submit="Aggiungi alla stanza">{fields}<input type="hidden" name="adding" value="true"/><label>Agente<select aria-label="Agente" name="agentId" required defaultValue=""><option value="">Scegli un agente</option>{agents.filter(a=>!roomAgents.some(r=>r.id===a.id)).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label></ActionForm></details>
  </>:<><h2>Le tue chat</h2><RecentConversations compact items={recent.filter(c=>c.kind==='personal')}/><ActionForm action={personalAgentAction} submit="Scegli agente">{fields}<label>Agente della chat<select aria-label="Agente della chat" name="agentId" defaultValue={data.conversation.personal_agent_id??''}><option value="">Nessun agente</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label></ActionForm></>}
  <h3 className="eyebrow">File e testi {kind==='room'?'della stanza':'della chat'}</h3>
  {!files.length&&<p className="small muted">Nessun allegato.</p>}
  <ul className="attachment-list">{files.map(file=><li key={file.id}><Link href={`/documenti?id=${file.id}`}><strong>{file.title}</strong><p className="small muted">{processingLabels[[...file.document_versions].sort((a,b)=>b.version_number-a.version_number)[0]?.processing_status??'pending']}</p></Link></li>)}</ul>
  {kind==='room'&&<p className="notice">Chi entra vede la storia della stanza. I file che non può vedere restano nascosti per lui.</p>}
  <AttachmentForms companyId={scope.companyId} conversationId={id}/>
  <Link className="button button-outline" href="/chat">+ Nuova chat</Link>
 </aside></div>;
}
