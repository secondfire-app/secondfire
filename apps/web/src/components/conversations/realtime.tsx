'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {createClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {conversationTopic} from '@koala/core';
let browserClient:ReturnType<typeof createClient>|undefined;
function getClient(){return browserClient??=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'koala-realtime'}});}
const sessionSchema=z.object({token:z.string().min(1),userId:z.uuid()});
export function ConversationUpdates({companyId,userId}:{companyId:string;userId:string}){
 const router=useRouter();const [offline,setOffline]=useState(false);
 useEffect(()=>{
  const client=getClient();
  let closed=false;let channel:ReturnType<typeof client.channel>|undefined;let timer:ReturnType<typeof setTimeout>|undefined;
  const refresh=()=>{clearTimeout(timer);timer=setTimeout(()=>router.refresh(),100);};
  async function authorize(){
   const response=await fetch('/api/realtime',{cache:'no-store'});if(!response.ok)throw new Error('Accesso non disponibile');
   const session=sessionSchema.parse(await response.json());if(session.userId!==userId)throw new Error('Accesso cambiato');
   if(!closed)await client.realtime.setAuth(session.token);
  }
  void authorize().then(()=>{
   if(closed)return;
   channel=client.channel(conversationTopic(companyId,userId),{config:{private:true}}).on('broadcast',{event:'changed'},refresh).subscribe(status=>{
    if(closed)return;setOffline(status==='CHANNEL_ERROR'||status==='TIMED_OUT');if(status==='SUBSCRIBED')refresh();
   });
  }).catch(()=>{if(!closed)setOffline(true);});
  const renew=setInterval(()=>void authorize().catch(()=>{if(!closed)setOffline(true);}),60000);
  const focus=()=>{refresh();void authorize().catch(()=>setOffline(true));};window.addEventListener('focus',focus);
  return ()=>{closed=true;clearTimeout(timer);clearInterval(renew);window.removeEventListener('focus',focus);if(channel)void client.removeChannel(channel);};
 },[companyId,userId,router]);
 return offline?<p role="status" className="notice">Aggiornamenti in pausa. <button type="button" onClick={()=>router.refresh()}>Ricarica i messaggi</button></p>:null;
}
