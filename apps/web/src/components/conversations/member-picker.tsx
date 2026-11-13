'use client';
import {useActionState,useRef,useState} from 'react';
import {memberAction,previewPerson} from '@/app/(workspace)/chat/actions';
import {Button} from '@/components/ui/button';
export function MemberPicker({companyId,conversationId,people}:{companyId:string;conversationId:string;people:readonly {id:string;name:string}[]}){
 const [state,action,pending]=useActionState(memberAction,{});const [count,setCount]=useState<number|null>(null);const [error,setError]=useState<string|null>(null);const request=useRef(0);
 async function preview(userId:string){
  const current=++request.current;setCount(null);setError(null);if(!userId)return;
  const data=new FormData();data.set('companyId',companyId);data.set('conversationId',conversationId);data.set('userId',userId);
  const result=await previewPerson(data);if(current!==request.current)return;
  if('count' in result)setCount(result.count);else setError(result.error??'Controllo non riuscito.');
 }
 return <details><summary>Aggiungi una persona</summary><form action={action} className="stack-small">
  <input type="hidden" name="companyId" value={companyId}/><input type="hidden" name="conversationId" value={conversationId}/><input type="hidden" name="adding" value="true"/>
  <label>Persona<select aria-label="Persona" name="userId" required defaultValue="" onChange={event=>void preview(event.target.value)}><option value="">Scegli una persona</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  {count!==null&&<p role="status">Messaggi che resteranno nascosti per questa persona: {count}</p>}
  <Button type="submit" disabled={pending||count===null}>{pending?'Attendi…':'Aggiungi alla stanza'}</Button>
  {(error||state.error)&&<p role="alert" className="error">{error||state.error}</p>}{state.success&&<p role="status">{state.success}</p>}
 </form></details>;
}
