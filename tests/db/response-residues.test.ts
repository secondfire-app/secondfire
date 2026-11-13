import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,expect,it} from 'vitest';
import {listMessages,type DatabaseClient} from '../../packages/db/src/index';
import {checked,cleanup,sql} from '../helpers';
import {conversationFixture,member,post,publishedAgent,room} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>;
beforeAll(async()=>{f=await conversationFixture();});
afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));await sql.end();});
it('limite comune per persona su ingressi, uscite e agenti, prima degli eventi',async()=>{
 const id=await room(f.author,f.companyId),agent=await publishedAgent(f.owner,f.companyId);
 await expect(sql.begin(async tx=>{
  await tx`select set_config('koala.room_change_limit','2',true)`;
  await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:f.author.id,role:'authenticated'})},true)`;
  await tx`set local role authenticated`;
  await tx`select public.change_conversation_member(${f.companyId},${id},${f.reader.id},true)`;
  await tx`select public.change_conversation_member(${f.companyId},${id},${f.reader.id},false)`;
  await tx`select public.change_conversation_agent(${f.companyId},${id},${agent},true)`;
 })).rejects.toMatchObject({code:'KC007'});
});
it('il limite viene controllato prima di prenotare un allegato',async()=>{
 const id=await room(f.reader,f.companyId);
 await expect(sql.begin(async tx=>{
  await tx`select set_config('koala.message_rate_limit','0',true)`;
  await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:f.reader.id,role:'authenticated'})},true)`;await tx`set local role authenticated`;
  await tx`select public.check_attachment_message_rate(${f.companyId}::uuid,${id}::uuid)`;
 })).rejects.toMatchObject({code:'KC005'});
});
it('cursore nascosto richiesto da un membro equivale a inesistente',async()=>{
 const id=await room(f.author,f.companyId,[f.reader.id,f.third.id]);
 const hidden=checked(await post(f.author,f.companyId,id,'Privato',{private_recipient:f.reader.id}));
 const query=(before:string)=>listMessages(f.third.client as DatabaseClient,{companyId:f.companyId,conversationId:id,before});
 expect(await query(hidden)).toEqual(await query(randomUUID()));
});
it('risposta privata rifiutata se il destinatario ha lasciato la stanza',async()=>{
 const id=await room(f.author,f.companyId,[f.reader.id]);
 const secret=checked(await post(f.author,f.companyId,id,'Privato',{private_recipient:f.reader.id}));
 expect((await member(f.author,f.companyId,id,f.reader.id,false)).error).toBeNull();
 expect((await post(f.author,f.companyId,id,'Risposta',{reply_to:secret})).error?.code).toBe('KC001');
});
it('annulla l’allegato se un invio concorrente esaurisce il limite dopo il controllo',async()=>{
 const {documentFor}=await import('../conversations');const {admin}=await import('../helpers');
 const id=await room(f.reader,f.companyId),file=await documentFor(f.reader,f.companyId,'Allegato da annullare',{conversationId:id});
 for(let i=0;i<30;i++)checked(await post(f.reader,f.companyId,id,`Esaurimento ${i}`));
 expect((await post(f.reader,f.companyId,id,'Allegato',{sources:[{version_id:file.id}]})).error?.code).toBe('KC005');
 const path=checked(await admin.rpc('discard_unposted_attachment',{target_company:f.companyId,target_version:file.id,actor:f.reader.id}));
 expect((await admin.storage.from('documents').remove([path])).error).toBeNull();
 expect(checked(await f.reader.client.from('documents').select('id').eq('id',file.document_id))).toEqual([]);
 expect(await sql`select id from public.document_versions where id=${file.id}`).toHaveLength(0);
});
it('la pulizia della migrazione elimina assegnazioni storiche di allegati anche pubblicate',async()=>{
 const {readFileSync,readdirSync}=await import('node:fs');
 const {documentFor}=await import('../conversations');const {createAgentDraft}=await import('../../packages/db/src/index');
 const agent=await publishedAgent(f.owner,f.companyId),id=await room(f.owner,f.companyId),file=await documentFor(f.owner,f.companyId,'Allegato storico',{conversationId:id});
 const [version]=await sql`select id from public.agent_versions where agent_id=${agent} and status='published'`;
 await sql.begin(async tx=>{
  await tx`alter table public.agent_version_documents disable trigger guard_agent_document`;
  await tx`alter table public.agent_version_documents disable trigger guard_agent_conversation_document`;
  await tx`insert into public.agent_version_documents(company_id,agent_version_id,document_id) values(${f.companyId},${version!.id},${file.document_id})`;
  await tx`alter table public.agent_version_documents enable trigger guard_agent_document`;
  await tx`alter table public.agent_version_documents enable trigger guard_agent_conversation_document`;
 });
 await expect(createAgentDraft(f.owner.client as DatabaseClient,{companyId:f.companyId,agentId:agent})).rejects.toMatchObject({code:'KA008'});
 const filename=readdirSync('supabase/migrations').find(name=>name.endsWith('phase04b_residues.sql'))!;
 const migration=readFileSync(`supabase/migrations/${filename}`,'utf8');
 const cleanupSql=migration.slice(migration.indexOf('ALTER TABLE public.agent_version_documents DISABLE'),migration.indexOf('CREATE FUNCTION public.check_attachment_message_rate'));
 await sql.begin(tx=>tx.unsafe(cleanupSql));
 expect(await createAgentDraft(f.owner.client as DatabaseClient,{companyId:f.companyId,agentId:agent})).toBeTruthy();
 expect(await sql`select * from public.agent_version_documents where document_id=${file.document_id}`).toHaveLength(0);
});
