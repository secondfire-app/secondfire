'use client';
import {useRouter} from 'next/navigation';
import {useActionState,useRef,useState} from 'react';
import {calledAgents,suggestedAgents,DOCUMENT_AUDIENCE_WARNING,type PublicAgent} from '@koala/core';
import {sendMessage,sourceAudience} from '@/app/(workspace)/chat/actions';
import type {FormState} from '@/components/action-form';
import {Button} from '@/components/ui/button';
type Source=Readonly<{documentId:string;versionId:string;title:string;version:number}>;
export function Composer({companyId,conversationId,agents,initialAgent='',sources=[],people=[]}:{companyId:string;conversationId?:string;agents:readonly PublicAgent[];initialAgent?:string;sources?:readonly Source[];people?:readonly {id:string;name:string}[]}){
 const router=useRouter();
 const [body,setBody]=useState('');const [warning,setWarning]=useState<string|null>(null);const [checking,setChecking]=useState(false);
 const [recipientId,setRecipientId]=useState('');
 const form=useRef<HTMLFormElement>(null),textarea=useRef<HTMLTextAreaElement>(null),request=useRef(0);const suggestions=suggestedAgents(body,agents);
 const [state,action,pending]=useActionState(async(previous:FormState,data:FormData)=>{
  const result=await sendMessage(previous,data);
  if(result.success){setBody('');setWarning(null);form.current?.reset();if(result.responsePath)router.replace(result.responsePath);}
  return result;
 },{});
 async function sourceChanged(versionId:string){
  const current=++request.current;setWarning(null);const source=sources.find(s=>s.versionId===versionId);
  if(!source||!conversationId){setChecking(false);return;}
  setChecking(true);const data=new FormData();data.set('companyId',companyId);data.set('conversationId',conversationId);data.set('documentId',source.documentId);
  const result=await sourceAudience(data);
  if(current!==request.current)return;
  setChecking(false);setWarning('error' in result?result.error??null:'visible' in result&&!result.visible?DOCUMENT_AUDIENCE_WARNING:null);
 }
 return <form ref={form} action={action} className="composer panel stack-small"><fieldset disabled={pending}>
  <input type="hidden" name="companyId" value={companyId}/>{conversationId&&<input type="hidden" name="conversationId" value={conversationId}/>}
  {calledAgents(body,agents).map(id=><input key={id} type="hidden" name="calledAgent" value={id}/>)}
  <label className="sr-only" htmlFor="message-body">Messaggio</label>
  <textarea ref={textarea} id="message-body" name="body" value={body} onChange={e=>setBody(e.target.value)} maxLength={20000} required placeholder={conversationId?'Scrivi qui. Usa @ per chiamare un agente…':'Scrivi al tuo agente…'} disabled={pending}
   onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();if(!pending&&!checking)form.current?.requestSubmit();}}}/>
  {suggestions.length>0&&<ul className="mention-list" aria-label="Agenti da chiamare">{suggestions.map(agent=><li key={agent.id}><button type="button" onClick={()=>{setBody(body.replace(/@[^@\n]*$/u,`@${agent.name} `));textarea.current?.focus();}}>{agent.name}, {agent.role}</button></li>)}</ul>}
  <div className="row wrap composer-options">
   {!conversationId&&<label>Agente<select aria-label="Agente" name="agentId" defaultValue={initialAgent}><option value="">Scegli dopo</option>{agents.map(agent=><option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>}
   <details className="composer-secondary"><summary>Documenti e visibilità</summary><div className="stack-small">
   {sources.length>0&&<label>Cita un documento<select aria-label="Cita un documento" name="sourceVersion" onChange={event=>void sourceChanged(event.target.value)}><option value="">Nessun documento</option>{sources.map(source=><option key={source.versionId} value={source.versionId}>{source.title}, versione {source.version}</option>)}</select></label>}
   {people.length>0&&<label>Visibilità<select aria-label="Visibilità" name="recipientId" value={recipientId} onChange={event=>setRecipientId(event.target.value)}><option value="">Tutti nella stanza</option>{people.map(person=><option key={person.id} value={person.id}>Privato verso {person.name}</option>)}</select></label>}
   </div></details>
   <Button type="submit" disabled={pending||checking}>{pending?'Invio…':'Invia'}</Button>
  </div>
  {checking&&<p role="status">Controllo chi può vedere il documento…</p>}
  {warning&&<div className="notice stack-small"><p>{warning}</p><label><input type="checkbox" name="acknowledged" required/> Ho letto l’avviso e voglio inviare.</label></div>}
  {state.error&&<p role="alert" className="error">{state.error}</p>}
  <p className="small muted">Invio per inviare, Maiusc+Invio per andare a capo.</p>
 </fieldset></form>;
}
