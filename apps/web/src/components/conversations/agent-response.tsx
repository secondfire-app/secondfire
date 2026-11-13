'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {z} from 'zod';
const eventSchema=z.discriminatedUnion('type',[
 z.object({type:z.literal('started'),id:z.uuid(),name:z.string()}),z.object({type:z.literal('ready'),private:z.boolean()}),
 z.object({type:z.literal('delta'),text:z.string()}),z.object({type:z.literal('done'),responseId:z.uuid().nullable()}),
 z.object({type:z.literal('error'),message:z.string()}),z.object({type:z.literal('busy')}),
]);
export function AgentResponse({companyId,questionId,agentId,name,autoStart,state,room}:{room:boolean;companyId:string;questionId:string;agentId:string;name:string;autoStart:boolean;state?:{outcome:string;reason:string|null}}){
 const router=useRouter(),started=useRef(false),execution=useRef<string|null>(null),request=useRef<AbortController|null>(null);
 const [busy,setBusy]=useState(false),[text,setText]=useState(''),[error,setError]=useState<string|null>(null),[privateResponse,setPrivate]=useState(false);
 const start=useCallback(async(retry:boolean)=>{
  setBusy(true);setText('');setError(null);const controller=new AbortController();request.current=controller;
  try{
   const response=await fetch('/api/responses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({companyId,questionId,agentId,retry}),signal:controller.signal});
   if(!response.ok||!response.body)throw new Error('Risposta non disponibile. Riprova.');
   const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',ended=false;
   try{while(true){
    const next=await reader.read();if(next.done)break;buffer+=decoder.decode(next.value,{stream:true});
    if(buffer.length>100000)throw new Error('Risposta non valida. Riprova.');
    let boundary:number;while((boundary=buffer.indexOf('\n'))>=0){
     const event=eventSchema.parse(JSON.parse(buffer.slice(0,boundary)));buffer=buffer.slice(boundary+1);
     if(event.type==='started')execution.current=event.id;
     if(event.type==='ready')setPrivate(event.private);
     if(event.type==='delta')setText(previous=>previous+event.text);
     if(event.type==='error'){setError(event.message);setText('');ended=true;}
     if(event.type==='done')ended=true;
     if(event.type==='busy'){setError('La risposta è già in corso. Attendi e ricarica i messaggi.');ended=true;}
    }
   }}finally{reader.releaseLock();}
   if(!ended){setText('');setError('La risposta si è interrotta. Riprova.');}
  }catch{setText('');setError(controller.signal.aborted?'Risposta fermata.':'Risposta non disponibile. Riprova.');}
  finally{setBusy(false);router.refresh();}
 },[companyId,questionId,agentId,router]);
 useEffect(()=>{if(autoStart&&!state&&!started.current){started.current=true;void start(false);}},[autoStart,state,start]);
 async function stop(){
  try{if(execution.current)await fetch('/api/responses/cancel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({executionId:execution.current})});}
  finally{request.current?.abort();}
 }
 if(state?.outcome==='completed')return null;
 const failure=error??(state?state.outcome==='running'?'La risposta risulta in corso. Riprova per verificarne lo stato.':state.reason:null);
 if(!busy&&!failure&&!autoStart)return null;
 return <section className={`agent-response ${room&&privateResponse?'private-message':''}`} aria-label={`Risposta di ${name}`}>
  <p><strong>{name}</strong> <span className="small muted">dipendente virtuale</span></p>
  {room&&privateResponse&&<p className="eyebrow">Risposta privata, la vedi solo tu</p>}
  {busy&&<><p role="status">Sta scrivendo…</p><button type="button" className="text-action" onClick={()=>void stop().catch(()=>undefined)}>Ferma</button></>}
  {text&&busy&&<p className="message-text" aria-live="polite">{text}</p>}
  {failure&&!busy&&<p role="alert" className="error">{failure} <button type="button" className="text-action" onClick={()=>void start(true)}>Riprova</button></p>}
  {room&&privateResponse&&<p className="small">Per farla leggere a tutti scrivila tu nella stanza</p>}
 </section>;
}
