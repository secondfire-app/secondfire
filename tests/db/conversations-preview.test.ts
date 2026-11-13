import {afterAll,beforeAll,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {checked,cleanup,sql} from '../helpers';
import {chat,conversationFixture,member,post,room,type Person} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>,shared:string,personal:string,authorMessage:string;
const refused={code:'42501',message:'Conversation unavailable'};
const failure=(result:{error:{code?:string;message?:string}|null})=>({code:result.error?.code,message:result.error?.message});
const preview=(p:Person,conversationId:string,person:string,companyId=f.companyId)=>p.client.rpc('preview_conversation_member',{target_company:companyId,target_conversation:conversationId,person});
beforeAll(async()=>{
 f=await conversationFixture();shared=await room(f.author,f.companyId,[f.reader.id,f.third.id]);personal=await chat(f.author,f.companyId);
 authorMessage=checked(await post(f.author,f.companyId,shared,'Messaggio per tutti'));
});
afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));await sql.end();});
it('anteprima rifiutata per sé stessi, membri, esterni e non membri con lo stesso errore',async()=>{
 const attempts=[preview(f.author,shared,f.author.id),preview(f.author,shared,f.reader.id),preview(f.author,shared,f.outsider.id),
  preview(f.owner,shared,f.manager.id),preview(f.author,randomUUID(),f.manager.id),preview(f.author,personal,f.manager.id)];
 for(const result of await Promise.all(attempts)){expect(result.data).toBeNull();expect(failure(result)).toEqual(refused);}
});
it('il conteggio include solo messaggi leggibili da chi chiede',async()=>{
 checked(await post(f.author,f.companyId,shared,'Privato fra autore e lettore',{private_recipient:f.reader.id}));
 expect(checked(await preview(f.third,shared,f.manager.id))).toBe(0);
 checked(await post(f.third,f.companyId,shared,'Privato della terza verso autore',{private_recipient:f.author.id}));
 expect(checked(await preview(f.third,shared,f.manager.id))).toBe(1);
 expect(checked(await preview(f.reader,shared,f.manager.id))).toBe(1);
 expect(checked(await preview(f.author,shared,f.manager.id))).toBe(2);
});
it('ID di conversazione o di messaggio non distinguono inesistente, estraneo e non autore',async()=>{
 const missing=randomUUID();
 const results=await Promise.all([
  post(f.manager,f.companyId,shared),post(f.manager,f.companyId,missing),
  f.manager.client.rpc('delete_message',{target_company:f.companyId,target_message:authorMessage}),
  f.manager.client.rpc('delete_message',{target_company:f.companyId,target_message:missing}),
  f.reader.client.rpc('delete_message',{target_company:f.companyId,target_message:authorMessage}),
  member(f.manager,f.companyId,shared,f.manager.id,true),member(f.manager,f.companyId,missing,f.manager.id,true),
  f.manager.client.rpc('change_conversation_agent',{target_company:f.companyId,target_conversation:shared,target_agent:randomUUID(),adding:true}),
  f.manager.client.rpc('change_conversation_agent',{target_company:f.companyId,target_conversation:missing,target_agent:randomUUID(),adding:true}),
  f.manager.client.rpc('choose_personal_agent',{target_company:f.companyId,target_conversation:personal,target_agent:null}),
  f.manager.client.rpc('choose_personal_agent',{target_company:f.companyId,target_conversation:missing,target_agent:null}),
 ]);
 for(const result of results)expect(failure(result)).toEqual(refused);
 expect(checked(await f.author.client.from('messages').select('body').eq('id',authorMessage).single()).body).toBe('Messaggio per tutti');
});
it('il controllo di appartenenza precede il blocco della conversazione',async()=>{
 const waited=await sql.begin(async tx=>{
  await tx`select id from public.conversations where id=${shared} for update`;
  const started=Date.now();
  const outcome=await Promise.race([post(f.manager,f.companyId,shared).then(failure),new Promise(resolve=>setTimeout(()=>resolve('bloccato'),3000))]);
  return {outcome,elapsed:Date.now()-started};
 });
 expect(waited.outcome).toEqual(refused);expect(waited.elapsed).toBeLessThan(3000);
});
it('le varianti con persona arbitraria non sono eseguibili dalle sessioni',async()=>{
 for(const signature of ['private.is_conversation_member(uuid,uuid,uuid)','private.can_read_message(uuid,uuid,uuid)']){
  const [row]=await sql`select has_function_privilege('authenticated',${signature},'execute') as allowed`;expect(row?.allowed).toBe(false);
 }
 const policies=await sql`select qual from pg_policies where schemaname='public' and tablename in ('conversations','conversation_members','conversation_agents','messages','message_sources')`;
 expect(policies).toHaveLength(5);
 for(const policy of policies)expect(policy.qual).toMatch(/private\.(is_my_conversation|can_read_my_message)\(company_id, \w+\)/);
 await expect(sql.begin(async tx=>{
  await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:f.manager.id,role:'authenticated'})},true)`;await tx`set local role authenticated`;
  return tx`select private.can_read_message(${f.companyId}::uuid,${authorMessage}::uuid,${f.author.id}::uuid)`;
 })).rejects.toMatchObject({code:'42501'});
});
