import {afterAll,afterEach,beforeAll,expect,it} from 'vitest';
import {type RealtimeChannel} from '@supabase/supabase-js';
import {conversationTopic} from '../../packages/core/src/conversations';
import {anonymous,checked,cleanup,sql} from '../helpers';
import {conversationFixture,documentFor,room,type Person} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>;
const channels:{client:ReturnType<typeof anonymous>;channel:RealtimeChannel}[]=[];
beforeAll(async()=>{f=await conversationFixture();});
afterEach(async()=>{for(const entry of channels.splice(0))await entry.client.removeChannel(entry.channel);});
afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));await sql.end();});
async function connect(p:Person){
 const client=anonymous();await client.realtime.setAuth(checked(await p.client.auth.getSession()).session!.access_token);return client;
}
async function listen(p:Person){
 const events:unknown[]=[];const client=await connect(p);
 const channel=client.channel(conversationTopic(f.companyId,p.id),{config:{private:true}}).on('broadcast',{event:'changed'},event=>events.push(event.payload));
 channels.push({client,channel});
 await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Iscrizione scaduta')),8000);
  channel.subscribe(status=>{if(status==='SUBSCRIBED'){clearTimeout(timer);resolve();}else if(['CHANNEL_ERROR','TIMED_OUT'].includes(status)){clearTimeout(timer);reject(new Error(status));}});});
 return {events,channel};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,800));
it('un client non può trasmettere sui canali privati: gli altri membri non ricevono nulla',async()=>{
 await room(f.author,f.companyId,[f.reader.id,f.third.id]);
 const reader=await listen(f.reader),author=await listen(f.author),attacker=await listen(f.third);
 await settle();reader.events.length=0;author.events.length=0;
 const forged={changed:true,id:'00000000-0000-4000-8000-000000000000'};
 await attacker.channel.send({type:'broadcast',event:'changed',payload:forged});
 const client=await connect(f.third);const foreign=client.channel(conversationTopic(f.companyId,f.reader.id),{config:{private:true}});
 channels.push({client,channel:foreign});
 const direct=await foreign.httpSend('changed',forged).then(result=>result.success,()=>false);
 await settle();
 expect(reader.events).toEqual([]);expect(author.events).toEqual([]);
 expect(direct).toBe(false);
});
it('i battiti dell’elaborazione non notificano; il cambio di stato sì',async()=>{
 const shared=await room(f.author,f.companyId,[f.reader.id]);
 const file=await documentFor(f.author,f.companyId,'Allegato per battiti',{conversationId:shared});
 const topic=conversationTopic(f.companyId,f.reader.id);
 const count=async()=>Number((await sql`select count(*) as n from realtime.messages where topic=${topic}`)[0]?.n);
 const before=await count();
 for(let beat=0;beat<3;beat++)await sql`update public.document_versions set processing_claimed_at=clock_timestamp() where id=${file.id}`;
 expect(await count()).toBe(before);
 await sql`update public.document_versions set processing_status='failed',failure_reason='Prova di stato' where id=${file.id}`;
 expect(await count()).toBeGreaterThan(before);
});
