import {afterAll,beforeAll,expect,it} from 'vitest';
import {listConversations} from '../../packages/db/src/conversations';
import type {DatabaseClient} from '../../packages/db/src/index';
import {checked,cleanup,sql} from '../helpers';
import {chat,conversationFixture,documentFor,post,room,type Person} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>,personal:string,message:string,attachment:Awaited<ReturnType<typeof documentFor>>;
const vector=JSON.stringify(Array(1024).fill(0));
const search=(p:Person,term:string)=>p.client.rpc('search_documents',{target_company:f.companyId,query_text:term,query_embedding:vector,query_model:'deterministic-test',target_agent:null}).then(checked);
beforeAll(async()=>{
 f=await conversationFixture();personal=await chat(f.author,f.companyId);
 const source=await documentFor(f.author,f.companyId,'Fonte aziendale citata in chat personale',{access:[{kind:'company'}]});
 message=checked(await post(f.author,f.companyId,personal,'Messaggio personale con fonte',{sources:[{version_id:source.id}]}));
 attachment=await documentFor(f.author,f.companyId,'Allegato personale corbezzolo riservato',{conversationId:personal});
});
afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));await sql.end();});
it.each(['owner','manager'] as const)('chat personale: %s non ottiene messaggi, fonti, allegati, ricerca e file',async who=>{
 const p=f[who];
 expect(checked(await p.client.from('messages').select('*').eq('conversation_id',personal))).toEqual([]);
 expect(checked(await p.client.from('messages').select('*').eq('id',message))).toEqual([]);
 expect(checked(await p.client.from('message_sources').select('*').eq('message_id',message))).toEqual([]);
 expect(checked(await p.client.from('documents').select('*').eq('id',attachment.document_id))).toEqual([]);
 expect(checked(await p.client.from('document_versions').select('*').eq('id',attachment.id))).toEqual([]);
 expect(checked(await p.client.from('document_chunks').select('id').eq('version_id',attachment.id))).toEqual([]);
 expect((await search(p,'corbezzolo')).some((r:{document_id:string})=>r.document_id===attachment.document_id)).toBe(false);
 const storage=p.client.storage.from('documents');
 expect((await storage.createSignedUrl(attachment.storage_path,60)).error).not.toBeNull();
 expect((await storage.download(attachment.storage_path)).error).not.toBeNull();
 const folder=attachment.storage_path.split('/').slice(0,2).join('/');
 expect((await storage.list(folder)).data??[]).toEqual([]);
 // Controllo positivo: l'autrice li ottiene con la propria sessione.
 expect(checked(await f.author.client.from('message_sources').select('*').eq('message_id',message))).toHaveLength(1);
 expect((await search(f.author,'corbezzolo')).some((r:{document_id:string})=>r.document_id===attachment.document_id)).toBe(true);
});
it('i recenti non rivelano attività di messaggi nascosti',async()=>{
 const first=await room(f.author,f.companyId,[f.reader.id,f.third.id]);
 const second=await room(f.author,f.companyId,[f.reader.id,f.third.id]);
 checked(await post(f.author,f.companyId,second,'Messaggio visibile più recente'));
 checked(await post(f.author,f.companyId,first,'Privato per la terza',{private_recipient:f.third.id}));
 const order=async(p:Person)=>(await listConversations(p.client as DatabaseClient,f.companyId)).map(row=>row.id).filter(id=>[first,second].includes(id));
 expect(await order(f.reader)).toEqual([second,first]);
 expect(await order(f.third)).toEqual([first,second]);
 const rows=checked(await f.reader.client.from('conversations').select('id,messages(body)').eq('id',first).single());
 expect(JSON.stringify(rows)).not.toContain('Privato per la terza');
});
it('un allegato di stanza non si trova con la ricerca del titolare che non è membro',async()=>{
 const isolated=await room(f.author,f.companyId,[f.reader.id]);
 const file=await documentFor(f.author,f.companyId,'Allegato stanza giuggiolo per la ricerca',{conversationId:isolated});
 expect((await search(f.reader,'giuggiolo')).some((r:{document_id:string})=>r.document_id===file.document_id)).toBe(true);
 for(const p of [f.owner,f.manager,f.third])expect((await search(p,'giuggiolo')).some((r:{document_id:string})=>r.document_id===file.document_id)).toBe(false);
});
