import {afterAll,afterEach,beforeAll,expect,it} from 'vitest';
import {z} from 'zod';
import {type RealtimeChannel} from '@supabase/supabase-js';
import {conversationTopic} from '../../packages/core/src/conversations';
import {anonymous,checked,cleanup,sql} from '../helpers';
import {chat,conversationFixture,documentFor,member,post,room,type Person} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>;
const channels:{client:ReturnType<typeof anonymous>;channel:RealtimeChannel}[]=[];
beforeAll(async()=>{f=await conversationFixture();});
afterEach(async()=>{for(const entry of channels.splice(0))await entry.client.removeChannel(entry.channel);});
afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));await sql.end();});
async function subscribe(person:Person,companyId=f.companyId,userId=person.id,privateChannel=true){
 const events:unknown[]=[];const client=anonymous();await client.realtime.setAuth(checked(await person.client.auth.getSession()).session!.access_token);
 const channel=client.channel(conversationTopic(companyId,userId),{config:{private:privateChannel}}).on('broadcast',{event:'changed'},event=>events.push(event.payload));
 channels.push({client,channel});
 const status=await new Promise<string>(resolve=>{
  const timer=setTimeout(()=>resolve('TEST_TIMEOUT'),8000);
  channel.subscribe(value=>{if(['SUBSCRIBED','CHANNEL_ERROR','TIMED_OUT'].includes(value)){clearTimeout(timer);resolve(value);}});
 });
 return {events,status};
}
const notification=z.object({changed:z.literal(true),id:z.uuid()}).strict();
const settle=()=>new Promise(resolve=>setTimeout(resolve,300));
it('canali privati: identità, azienda e iscrizioni manuali',async()=>{
 const own=await subscribe(f.author);expect(own.status).toBe('SUBSCRIBED');
 expect((await subscribe(f.owner,f.companyId,f.author.id)).status).toBe('CHANNEL_ERROR');
 expect((await subscribe(f.outsider,f.companyId,f.outsider.id)).status).toBe('CHANNEL_ERROR');
 expect((await subscribe(f.owner,f.otherCompany,f.outsider.id)).status).toBe('CHANNEL_ERROR');
 const publicCopy=await subscribe(f.third,f.companyId,f.author.id,false);
 const id=await chat(f.author,f.companyId);const before=own.events.length;
 checked(await post(f.author,f.companyId,id,'Segreto canale personale'));
 await expect.poll(()=>own.events.length).toBeGreaterThan(before);await settle();expect(publicCopy.events).toEqual([]);
 expect(own.events).toHaveLength(1);expect(notification.safeParse(own.events[0]).success).toBe(true);
});
it('chat personale: collega, amministratore e titolare non ricevono eventi',async()=>{
 const listeners=await Promise.all([f.reader,f.manager,f.owner].map(p=>subscribe(p)));
 expect(listeners.map(l=>l.status)).toEqual(['SUBSCRIBED','SUBSCRIBED','SUBSCRIBED']);
 const author=await subscribe(f.author);const id=await chat(f.author,f.companyId);checked(await post(f.author,f.companyId,id,'Solo mia'));
 await expect.poll(()=>author.events.length).toBeGreaterThan(0);await settle();
 for(const listener of listeners)expect(listener.events).toEqual([]);
});
it('pubblico delle fonti e revoca applicati a ogni invio, anche su connessioni aperte',async()=>{
 const shared=await room(f.author,f.companyId,[f.reader.id,f.third.id]);
 const source=await documentFor(f.author,f.companyId,'Sorgente realtime riservata',{access:[{kind:'person',user_id:f.reader.id}]});
 const author=await subscribe(f.author),reader=await subscribe(f.reader),third=await subscribe(f.third),outside=await subscribe(f.manager);
 await settle();author.events.length=0;reader.events.length=0;third.events.length=0;outside.events.length=0;
 checked(await post(f.author,f.companyId,shared,'Messaggio da non trasmettere alla terza',{sources:[{version_id:source.id}]}));
 await expect.poll(()=>reader.events.length).toBeGreaterThan(0);await settle();expect(third.events).toEqual([]);expect(outside.events).toEqual([]);
 expect(reader.events).toHaveLength(1);expect(notification.safeParse(reader.events[0]).success).toBe(true);
 expect((await f.author.client.rpc('set_document_access',{target_company:f.companyId,target_document:source.document_id,entries:[{kind:'person',user_id:f.reader.id},{kind:'person',user_id:f.third.id}]})).error).toBeNull();
 await expect.poll(()=>third.events.length).toBeGreaterThan(0);
 expect((await member(f.author,f.companyId,shared,f.reader.id,false)).error).toBeNull();await settle();reader.events.length=0;third.events.length=0;
 checked(await post(f.author,f.companyId,shared,'Dopo uscita'));
 await expect.poll(()=>third.events.length).toBeGreaterThan(0);await settle();expect(reader.events).toEqual([]);
 expect(checked(await f.reader.client.from('messages').select('*').eq('conversation_id',shared))).toEqual([]);
 expect((await member(f.author,f.companyId,shared,f.third.id,false)).error).toBeNull();
});
it('messaggi privati ed allegati notificano soltanto chi può leggerli',async()=>{
 const shared=await room(f.author,f.companyId,[f.reader.id,f.third.id]);
 const author=await subscribe(f.author),reader=await subscribe(f.reader),third=await subscribe(f.third);
 await settle();author.events.length=0;reader.events.length=0;third.events.length=0;
 checked(await post(f.author,f.companyId,shared,'Privato',{private_recipient:f.reader.id}));
 await expect.poll(()=>reader.events.length).toBeGreaterThan(0);await settle();expect(third.events).toEqual([]);
 await documentFor(f.reader,f.companyId,'Allegato notifica senza ricarica',{conversationId:shared});
 await expect.poll(()=>third.events.length).toBeGreaterThan(0);
 expect(third.events.every(event=>notification.safeParse(event).success)).toBe(true);
});
it('nessuna tabella di conversazione pubblica dati tramite Postgres Changes',async()=>{
 const tables=await sql`select tablename from pg_publication_tables where pubname='supabase_realtime' and schemaname='public'`;
 expect(tables.map(t=>t.tablename).filter(t=>['conversations','conversation_members','conversation_agents','messages','message_sources'].includes(t))).toEqual([]);
 const policies=await sql`select cmd from pg_policies where schemaname='realtime' and tablename='messages'`;
 expect(policies.some(p=>['INSERT','ALL'].includes(p.cmd))).toBe(false);
});
