import {afterAll,beforeAll,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {admin,anonymous,checked,cleanup,person,sql} from '../helpers';
import {chat,conversationFixture,documentFor,member,post,publishedAgent,room} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>,personal:string,shared:string,agentId:string,otherRoom:string,source:Awaited<ReturnType<typeof documentFor>>,sourcedMessage:string;
const tables=['conversations','conversation_members','conversation_agents','messages','message_sources'] as const;
beforeAll(async()=>{
 f=await conversationFixture();personal=await chat(f.author,f.companyId);shared=await room(f.author,f.companyId,[f.reader.id,f.third.id]);otherRoom=await room(f.outsider,f.otherCompany);
 agentId=await publishedAgent(f.owner,f.companyId);
 expect((await f.author.client.rpc('change_conversation_agent',{target_company:f.companyId,target_conversation:shared,target_agent:agentId,adding:true})).error).toBeNull();
 source=await documentFor(f.author,f.companyId,'Documento riservato a due persone',{access:[{kind:'person',user_id:f.reader.id}]});
 sourcedMessage=checked(await post(f.author,f.companyId,shared,'Testo nascosto alla terza',{sources:[{version_id:source.id}]}));
});
afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));await sql.end();});
it.each(['owner','manager','reader'] as const)('chat personale invisibile a %s',async who=>{
 const client=f[who].client;
 expect(checked(await client.from('conversations').select('*').eq('id',personal))).toEqual([]);
 expect(checked(await client.from('conversation_members').select('*').eq('conversation_id',personal))).toEqual([]);
 expect((await post(f[who],f.companyId,personal)).error?.code).toBe('42501');
 expect((await member(f[who],f.companyId,personal,f[who].id,true)).error).not.toBeNull();
});
it('una chat ha per sempre il solo creatore',async()=>{
 expect((await member(f.author,f.companyId,personal,f.reader.id,true)).error?.code).toBe('KC001');
 expect((await member(f.author,f.companyId,personal,f.author.id,false)).error?.code).toBe('KC001');
 expect(checked(await f.author.client.from('conversation_members').select('*').eq('conversation_id',personal))).toHaveLength(1);
});
it.each(tables)('%s: separazione aziende, lettura e scritture dirette',async table=>{
 expect(checked(await f.outsider.client.from(table).select('*').eq('company_id',f.companyId))).toEqual([]);
 expect((await anonymous().from(table).select('*')).error?.code).toBe('42501');
 for(const client of [f.outsider.client,f.author.client]){
  expect((await client.from(table).insert({company_id:f.companyId})).error?.code).toBe('42501');
  expect((await client.from(table).update({company_id:f.otherCompany}).eq('company_id',f.companyId)).error?.code).toBe('42501');
  expect((await client.from(table).delete().eq('company_id',f.companyId)).error?.code).toBe('42501');
 }
});
it('la stessa persona in due aziende non estende i propri poteri',async()=>{
 expect(checked(await f.owner.client.from('conversations').select('*').in('id',[shared,otherRoom]))).toEqual([]);
 expect((await member(f.owner,f.otherCompany,otherRoom,f.owner.id,true)).error?.code).toBe('42501');
 expect((await member(f.author,f.companyId,shared,f.outsider.id,true)).error?.code).toBe('KC001');
 expect((await post(f.author,f.otherCompany,shared)).error?.code).toBe('42501');
});
it('non membri non leggono, non scrivono e non elencano la stanza',async()=>{
 for(const p of [f.owner,f.manager]){
  expect(checked(await p.client.from('conversations').select('*,messages(*)').eq('id',shared))).toEqual([]);
  expect(checked(await p.client.from('messages').select('*').eq('conversation_id',shared))).toEqual([]);
  expect((await post(p,f.companyId,shared)).error?.code).toBe('42501');
 }
});
it('la regola del pubblico vale per lettura, relazione, fonti e conteggio',async()=>{
 for(const p of [f.author,f.reader])expect(checked(await p.client.from('messages').select('*').eq('id',sourcedMessage))).toHaveLength(1);
 expect(checked(await f.third.client.from('messages').select('*').eq('id',sourcedMessage))).toEqual([]);
 expect(checked(await f.third.client.from('message_sources').select('*').eq('message_id',sourcedMessage))).toEqual([]);
 expect((await f.third.client.from('messages').select('*',{count:'exact',head:true}).eq('id',sourcedMessage)).count).toBe(0);
 const combined=checked(await f.third.client.from('conversations').select('id,messages(id,body)').eq('id',shared).single());
 expect(combined.messages.some((m:{id:string})=>m.id===sourcedMessage)).toBe(false);
 expect((await post(f.third,f.companyId,shared,'Fonte rubata',{sources:[{version_id:source.id}]})).error?.code).toBe('42501');
});
it('avviso sulle fonti e anteprima rivelano solo booleano e conteggio',async()=>{
 expect(checked(await f.author.client.rpc('conversation_document_audience',{target_company:f.companyId,target_conversation:shared,target_document:source.document_id}))).toBe(false);
 expect(checked(await f.author.client.rpc('preview_conversation_member',{target_company:f.companyId,target_conversation:shared,person:f.manager.id}))).toBe(1);
 expect((await f.owner.client.rpc('preview_conversation_member',{target_company:f.companyId,target_conversation:shared,person:f.manager.id})).error?.code).toBe('42501');
});
it('un accesso nuovo rende leggibile anche il messaggio passato',async()=>{
 expect((await f.author.client.rpc('set_document_access',{target_company:f.companyId,target_document:source.document_id,entries:[{kind:'person',user_id:f.reader.id},{kind:'person',user_id:f.third.id}]})).error).toBeNull();
 expect(checked(await f.third.client.from('messages').select('*').eq('id',sourcedMessage))).toHaveLength(1);
 expect(checked(await f.author.client.rpc('conversation_document_audience',{target_company:f.companyId,target_conversation:shared,target_document:source.document_id}))).toBe(true);
});
it('messaggio privato: soltanto autore e destinatario, poi segnaposto senza testo',async()=>{
 const id=checked(await post(f.author,f.companyId,shared,'Segreto privato fantasia',{private_recipient:f.reader.id}));
 for(const p of [f.author,f.reader])expect(checked(await p.client.from('messages').select('*').eq('id',id))).toHaveLength(1);
 expect(checked(await f.third.client.from('messages').select('*').eq('id',id))).toEqual([]);
 expect((await f.reader.client.rpc('delete_message',{target_company:f.companyId,target_message:id})).error?.code).toBe('42501');
 expect((await f.author.client.rpc('delete_message',{target_company:f.companyId,target_message:id})).error).toBeNull();
 expect(checked(await f.reader.client.from('messages').select('*').eq('id',id).single())).toMatchObject({body:null,deleted_at:expect.any(String)});
 const [row]=await sql`select body from public.messages where id=${id}`;expect(row?.body).toBeNull();
});
it('cancellare mantiene le fonti e non allarga la visibilità',async()=>{
 const hidden=await documentFor(f.author,f.companyId,'Fonte solo autore per cancellazione');
 const id=checked(await post(f.author,f.companyId,shared,'Testo da cancellare',{sources:[{version_id:hidden.id}]}));
 expect((await f.author.client.rpc('delete_message',{target_company:f.companyId,target_message:id})).error).toBeNull();
 expect(checked(await f.author.client.from('message_sources').select('*').eq('message_id',id))).toHaveLength(1);
 expect(checked(await f.third.client.from('messages').select('*').eq('id',id))).toEqual([]);
});
it('membri aggiungono colleghi e agenti pubblicati senza permesso officina',async()=>{
 expect((await member(f.reader,f.companyId,shared,f.manager.id,true)).error).toBeNull();
 expect((await member(f.reader,f.companyId,shared,f.manager.id,false)).error?.code).toBe('42501');
 expect((await member(f.author,f.companyId,shared,f.manager.id,false)).error).toBeNull();
 const draft=checked(await f.owner.client.rpc('create_agent',{target_company:f.companyId,agent_name:'Solo bozza',agent_role:'Prova',agent_description:''}));
 expect((await f.reader.client.rpc('change_conversation_agent',{target_company:f.companyId,target_conversation:shared,target_agent:draft,adding:true})).error?.code).toBe('KC002');
 expect((await f.reader.client.rpc('change_conversation_agent',{target_company:f.companyId,target_conversation:shared,target_agent:agentId,adding:false})).error?.code).toBe('42501');
 const id=checked(await post(f.reader,f.companyId,shared,'@Paolo Fantasia',{called_agents:[agentId]}));
 expect(checked(await f.reader.client.from('messages').select('*').eq('id',id).single()).called_agent_ids).toEqual([agentId]);
 expect(checked(await f.author.client.from('messages').select('*').eq('author_type','agent'))).toEqual([]);
});
it('il titolare toglie persone solo se membro, e ciascuno può uscire',async()=>{
 expect((await member(f.owner,f.companyId,shared,f.third.id,false)).error?.code).toBe('42501');
 expect((await member(f.reader,f.companyId,shared,f.owner.id,true)).error).toBeNull();
 expect((await member(f.owner,f.companyId,shared,f.third.id,false)).error).toBeNull();
 expect((await member(f.owner,f.companyId,shared,f.owner.id,false)).error).toBeNull();
 expect(checked(await f.third.client.from('conversations').select('*').eq('id',shared))).toEqual([]);
});
it('allegato: membri attuali, nuovi ingressi e ricerca, senza privilegi del titolare',async()=>{
 const isolated=await room(f.author,f.companyId,[f.reader.id]);
 const attachment=await documentFor(f.author,f.companyId,'Allegato stanza roverella esclusivo',{conversationId:isolated});
 const vector=JSON.stringify(Array(1024).fill(0));
 const search=(p:typeof f.author)=>p.client.rpc('search_documents',{target_company:f.companyId,query_text:'roverella',query_embedding:vector,query_model:'deterministic-test',target_agent:null}).then(checked);
 for(const p of [f.author,f.reader])expect((await search(p)).some((r:{document_id:string})=>r.document_id===attachment.document_id)).toBe(true);
 for(const p of [f.owner,f.third])expect(checked(await p.client.from('documents').select('*').eq('id',attachment.document_id))).toEqual([]);
 expect((await f.owner.client.rpc('set_document_access',{target_company:f.companyId,target_document:attachment.document_id,entries:[{kind:'company'}]})).error?.code).toBe('42501');
 expect((await f.author.client.rpc('set_document_access',{target_company:f.companyId,target_document:attachment.document_id,entries:[]})).error?.code).toBe('42501');
 const count=checked(await f.author.client.rpc('preview_conversation_member',{target_company:f.companyId,target_conversation:isolated,person:f.third.id}));expect(count).toBe(0);
 expect((await member(f.reader,f.companyId,isolated,f.third.id,true)).error).toBeNull();
 expect(checked(await f.third.client.from('document_versions').select('*').eq('id',attachment.id))).toHaveLength(1);
 expect((await member(f.author,f.companyId,isolated,f.author.id,false)).error).toBeNull();
 expect(checked(await f.author.client.from('documents').select('*').eq('id',attachment.document_id))).toEqual([]);
 expect((await search(f.author)).some((r:{document_id:string})=>r.document_id===attachment.document_id)).toBe(false);
 expect((await f.author.client.storage.from('documents').createSignedUrl(attachment.storage_path,60)).error).not.toBeNull();
});
it('il registro di ingresso e uscita non contiene titolo o contenuti',async()=>{
 const events=checked(await f.owner.client.from('access_events').select('*').in('event_type',['room_member_added','room_member_removed']).eq('company_id',f.companyId));
 expect(events.length).toBeGreaterThan(0);expect(events.some(e=>e.event_type==='room_member_removed')).toBe(true);
 for(const event of events){expect(Object.keys(event.details)).toEqual(['person']);expect(event.document_id).toBeNull();expect(event.department_id).toBeNull();}
 expect(JSON.stringify(events)).not.toContain('Stanza riservata fantasia');expect(JSON.stringify(events)).not.toContain('Testo nascosto');
});
it('fonti, risposte, agenti e persone di altra azienda vengono rifiutati',async()=>{
 const otherDoc=await documentFor(f.outsider,f.otherCompany,'Fonte altra azienda');
 const otherMessage=checked(await post(f.outsider,f.otherCompany,otherRoom));
 for(const args of [{sources:[{version_id:otherDoc.id}]},{reply_to:otherMessage},{private_recipient:f.outsider.id},{called_agents:[randomUUID()]}])expect((await post(f.author,f.companyId,shared,'Tentativo estraneo',args)).error).not.toBeNull();
});
it('le fonti fissano versione e pezzo, senza collegamenti fra documenti diversi',async()=>{
 const chunks=checked(await f.author.client.from('document_chunks').select('id').eq('version_id',source.id));
 const id=checked(await post(f.author,f.companyId,shared,'Citazione di un pezzo preciso',{sources:[{version_id:source.id,chunk_id:chunks[0]!.id}]}));
 expect(checked(await f.author.client.from('message_sources').select('*').eq('message_id',id).single())).toMatchObject({version_id:source.id,chunk_id:chunks[0]!.id,document_id:source.document_id});
 const another=await documentFor(f.author,f.companyId,'Altra fonte per vincolo');
 expect((await post(f.author,f.companyId,shared,'Fonte incoerente',{sources:[{version_id:another.id,chunk_id:chunks[0]!.id}]})).error?.code).toBe('23503');
});
it('agente personale scelto senza permesso officina, e una sola persona autorizzata',async()=>{
 expect((await f.author.client.rpc('choose_personal_agent',{target_company:f.companyId,target_conversation:personal,target_agent:agentId})).error).toBeNull();
 const id=checked(await post(f.author,f.companyId,personal,'Messaggio personale con agente'));
 expect(checked(await f.author.client.from('messages').select('called_agent_ids').eq('id',id).single()).called_agent_ids).toEqual([agentId]);
 expect((await f.owner.client.rpc('choose_personal_agent',{target_company:f.companyId,target_conversation:personal,target_agent:agentId})).error?.code).toBe('42501');
});

it('eliminare un account conserva messaggi e nomi storici senza cambiare il pubblico',async()=>{
 const departed=await person('room-account-deleted');f.people.push(departed);
 checked(await admin.from('memberships').insert({company_id:f.companyId,user_id:departed.id,role:'member'}).select());
 const isolated=await room(f.author,f.companyId,[departed.id,f.reader.id]);
 const authored=checked(await post(departed,f.companyId,isolated,'Messaggio storico'));
 const received=checked(await post(f.author,f.companyId,isolated,'Privato storico',{private_recipient:departed.id}));
 await expect(sql`update public.messages set author_id=null where id=${authored}`).rejects.toMatchObject({code:'KC003'});
 await expect(sql`update public.messages set recipient_id=null where id=${received}`).rejects.toMatchObject({code:'KC003'});
 expect((await admin.auth.admin.deleteUser(departed.id)).error).toBeNull();
 expect(checked(await f.author.client.from('messages').select('*').eq('id',authored).single())).toMatchObject({body:'Messaggio storico',author_id:null,author_name:departed.email});
 expect(checked(await f.author.client.from('messages').select('*').eq('id',received).single())).toMatchObject({visibility:'private',recipient_id:null});
 expect(checked(await f.reader.client.from('messages').select('*').eq('id',received))).toEqual([]);
});
