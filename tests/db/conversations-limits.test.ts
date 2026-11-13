import {afterAll,beforeAll,expect,it} from 'vitest';
import {listMessages} from '../../packages/db/src/conversations';
import type {DatabaseClient} from '../../packages/db/src/index';
import {admin,checked,cleanup,person,sql} from '../helpers';
import {conversationFixture,post,room,type Person} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>;
const colleague=async(label:string)=>{
 const p=await person(label);f.people.push(p);
 checked(await admin.from('memberships').insert({company_id:f.companyId,user_id:p.id,role:'member'}).select());
 return p;
};
beforeAll(async()=>{f=await conversationFixture();});
afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));await sql.end();});
it('al massimo 30 messaggi al minuto per persona',async()=>{
 const chatty=await colleague('room-chatty');const id=await room(chatty,f.companyId);
 for(let index=0;index<30;index++)checked(await post(chatty,f.companyId,id,`Messaggio numero ${index}`));
 const refused=await post(chatty,f.companyId,id,'Uno di troppo');
 expect(refused.error?.code).toBe('KC005');
 expect(checked(await post(f.author,f.companyId,await room(f.author,f.companyId),'Altra persona'))).toBeTruthy();
});
it('al massimo 10 stanze nuove all’ora per persona; le chat personali restano libere',async()=>{
 const builder=await colleague('room-builder');
 for(let index=0;index<10;index++)await room(builder,f.companyId);
 const refused=await builder.client.rpc('create_conversation',{target_company:f.companyId,conversation_kind:'room',conversation_title:'Undicesima',people:[],chosen_agent:null});
 expect(refused.error?.code).toBe('KC006');
 expect((await builder.client.rpc('create_conversation',{target_company:f.companyId,conversation_kind:'personal',conversation_title:'Chat libera',people:[],chosen_agent:null})).error).toBeNull();
});
it('i limiti si configurano con le impostazioni del database',async()=>{
 const [row]=await sql`select private.message_rate_limit() as messages,private.room_rate_limit() as rooms`;
 expect(row).toEqual({messages:30,rooms:10});
 await expect(sql.begin(async tx=>{
  await tx`select set_config('koala.room_rate_limit','0',true)`;
  await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:f.author.id,role:'authenticated'})},true)`;await tx`set local role authenticated`;
  return tx`select public.create_conversation(${f.companyId}::uuid,'room','Limite zero',array[]::uuid[],null)`;
 })).rejects.toMatchObject({code:'KC006'});
});
it('i messaggi si leggono a pagine di 100 con un cursore, senza numero di pagina',async()=>{
 const id=await room(f.reader,f.companyId);
 await sql`insert into public.messages(company_id,conversation_id,author_type,author_id,author_name,body,created_at)
  select ${f.companyId},${id},'person',${f.reader.id},'Lettore','Storico '||n,now()-make_interval(secs=>n) from generate_series(1,150) n`;
 const client=f.reader.client as DatabaseClient;
 const first=await listMessages(client,{companyId:f.companyId,conversationId:id});
 expect(first.messages).toHaveLength(100);expect(first.nextCursor).toBe(first.messages.at(-1)!.id);
 const second=await listMessages(client,{companyId:f.companyId,conversationId:id,before:first.nextCursor});
 expect(second.messages).toHaveLength(52);expect(second.nextCursor).toBeNull();
 const ids=new Set([...first.messages,...second.messages].map(m=>m.id));expect(ids.size).toBe(152);
 await expect(listMessages(client,{companyId:f.companyId,conversationId:id,page:3})).rejects.toThrow();
 const stranger=await listMessages(f.third.client as DatabaseClient,{companyId:f.companyId,conversationId:id,before:first.nextCursor});
 expect(stranger).toEqual({messages:[],nextCursor:null});
});
it('il nome «Sistema» è riservato agli eventi della stanza',async()=>{
 for(const name of ['Sistema',' sistema ','SISTEMA'])await expect(sql`update public.profiles set display_name=${name} where id=${f.third.id}`).rejects.toMatchObject({code:'23514'});
 await sql`update public.profiles set display_name='Sistemazione Fantasia' where id=${f.third.id}`;
});
async function attach(p:Person,conversationId:string|null,body:string,documentId:string|null=null,expectedVersion=0){
 const {uploadDocument}=await import('../../packages/documents/src/index');
 const {deterministicEmbeddings}=await import('../../packages/models/src/index');
 return uploadDocument({client:p.client as DatabaseClient,writer:admin as DatabaseClient,embeddings:deterministicEmbeddings()},
  {companyId:f.companyId,conversationId,documentId,expectedVersion,access:conversationId||documentId?[]:[{kind:'company'}]},{name:'Allegato identico.txt',bytes:new TextEncoder().encode(body)});
}
it('un allegato identico a un documento aziendale si allega comunque, nei due sensi',async()=>{
 const id=await room(f.author,f.companyId,[f.reader.id]);
 await attach(f.author,null,'Listino identico in azienda e stanza');
 expect((await attach(f.author,id,'Listino identico in azienda e stanza')).processing_status).toBe('ready');
 expect((await attach(f.reader,id,'Nota prima nella stanza poi in azienda')).processing_status).toBe('ready');
 expect((await attach(f.reader,null,'Nota prima nella stanza poi in azienda')).processing_status).toBe('ready');
});
it('un documento di conversazione non si assegna a una versione di agente',async()=>{
 const {createAgent,createAgentDraft}=await import('../../packages/db/src/index');
 const client=f.owner.client as DatabaseClient;
 const agentId=await createAgent(client,{companyId:f.companyId,name:'Agente documenti',role:'Prova',description:''});
 const versionId=await createAgentDraft(client,{companyId:f.companyId,agentId});
 const id=await room(f.owner,f.companyId);const file=await attach(f.owner,id,'Allegato da non assegnare');
 const refused=await client.rpc('set_agent_document',{target_company:f.companyId,target_version:versionId,target_document:file.document_id,assigned:true});
 expect(refused.error?.code).toBe('KA008');
 await expect(sql`insert into public.agent_version_documents(company_id,agent_version_id,document_id) values(${f.companyId},${versionId},${file.document_id})`).rejects.toMatchObject({code:'KA008'});
});
it('nuove versioni di un allegato solo da chi l’ha caricato, non dal titolare membro',async()=>{
 const id=await room(f.reader,f.companyId,[f.owner.id,f.author.id]);
 const file=await attach(f.reader,id,'Prima versione allegato');
 for(const p of [f.owner,f.author]){
  await expect(attach(p,null,`Seconda versione di ${p.email}`,file.document_id,1)).rejects.toMatchObject({code:'42501'});
  const permissions=checked(await p.client.rpc('document_permissions',{target_company:f.companyId,target_document:file.document_id}));
  expect(permissions).toEqual({read:true,write:false,manage:false});
 }
 expect((await attach(f.reader,null,'Seconda versione del caricatore',file.document_id,1)).version_number).toBe(2);
});
