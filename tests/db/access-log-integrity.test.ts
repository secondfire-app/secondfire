import {afterAll,beforeAll,expect,it} from 'vitest';
import {admin,checked,cleanup,company,person,sql} from '../helpers';
// Il registro deve riportare ciò che il database ha davvero salvato, mai il valore inviato dal client.
type Person=Awaited<ReturnType<typeof person>>;
let owner:Person,manager:Person,author:Person,colleague:Person,companyId:string,departmentId:string,documentId:string;
const users:string[]=[];
beforeAll(async()=>{
  [owner,manager,author,colleague]=await Promise.all(['log-owner','log-admin','log-author','log-colleague'].map(async label=>{const p=await person(label);users.push(p.id);return p;})) as [Person,Person,Person,Person];
  companyId=await company(owner.id,'Registro Integro');
  for(const [p,role] of [[manager,'admin'],[author,'member'],[colleague,'member']] as const) checked(await admin.from('memberships').insert({company_id:companyId,user_id:p.id,role}).select());
  departmentId=checked(await owner.client.from('departments').insert({company_id:companyId,name:'Contabilità'}).select().single()).id;
  const reserved=checked(await author.client.rpc('reserve_document_upload',{target_company:companyId,target_document:null as unknown as string,file_name:'Registro.txt',media_type:'text/plain',byte_size:10,content_hash:'b'.repeat(64),entries:[{kind:'person',user_id:colleague.id,access_level:'read'}],expected_version:0}));
  documentId=checked(await author.client.from('document_versions').select('document_id').eq('id',reserved).single()).document_id;
});
afterAll(async()=>{await cleanup([companyId],users);await sql.end();});
const setAccess=(entries:unknown,p=author)=>p.client.rpc('set_document_access',{target_company:companyId,target_document:documentId,entries:entries as never});
const stored=async()=>(await sql`select kind,access_level,department_id::text,user_id::text from public.document_access where document_id=${documentId} order by kind,department_id,user_id`).map(row=>({...row}));
const lastAccessEvent=async()=>(await sql`select details from public.access_events where document_id=${documentId} and event_type='document_access_changed' order by occurred_at desc limit 1`)[0]?.details as {before:unknown;after:unknown};

it.each([
  ['entries null',null],
  ['un oggetto invece di un elenco',{kind:'company'}],
  ['livello null',[{kind:'company',access_level:null}]],
  ['livello sconosciuto',[{kind:'company',access_level:'admin'}]],
  ['chiave in più',[{kind:'company',access_level:'read',note:'falsa'}]],
  ['tipo sconosciuto',[{kind:'everyone',access_level:'read'}]],
  ['identificativo non valido',[{kind:'person',user_id:'non-un-uuid',access_level:'read'}]],
  ['identificativo numerico',[{kind:'person',user_id:12,access_level:'read'}]],
  ['azienda con reparto',[{kind:'company',department_id:'00000000-0000-4000-8000-000000000000',access_level:'read'}]],
  ['persona senza identificativo',[{kind:'person',access_level:'read'}]],
  ['voce non oggetto',['company']],
  ['voce doppia',[{kind:'company',access_level:'read'},{kind:'company',access_level:'write'}]],
])('rifiuta %s senza toccare accessi o registro',async(_label,entries)=>{
  const before=await stored();
  const events=async()=>(await sql`select count(*)::int as count from public.access_events where document_id=${documentId}`)[0]?.count;
  const count=await events();
  expect((await setAccess(entries)).error?.code).toBe('KD001');
  expect(await stored()).toEqual(before);
  expect(await events()).toBe(count);
});
it('identificativo maiuscolo normalizzato e registro uguale alle righe salvate',async()=>{
  const {error}=await setAccess([{kind:'person',user_id:colleague.id.toUpperCase(),access_level:'write'},{kind:'department',department_id:departmentId.toUpperCase()}]);
  expect(error).toBeNull();
  const rows=await stored();
  expect(rows).toEqual([{kind:'department',access_level:'read',department_id:departmentId,user_id:null},{kind:'person',access_level:'write',department_id:null,user_id:colleague.id}]);
  const details=await lastAccessEvent();
  expect(details.after).toEqual([expect.objectContaining(rows[0]!),expect.objectContaining(rows[1]!)]);
  expect(details.before).toEqual([expect.objectContaining({kind:'person',access_level:'read',department_id:null,user_id:colleague.id})]);
});
it('il registro di un caricamento nuovo riporta le righe salvate',async()=>{
  const version=checked(await author.client.rpc('reserve_document_upload',{target_company:companyId,target_document:null as unknown as string,file_name:'Nuovo.txt',media_type:'text/plain',byte_size:10,content_hash:'c'.repeat(64),entries:[{kind:'company'}],expected_version:0}));
  const created=checked(await author.client.from('document_versions').select('document_id').eq('id',version).single()).document_id;
  const [event]=await sql`select details from public.access_events where document_id=${created} and event_type='document_access_changed'`;
  expect(event?.details.after).toEqual([{kind:'company',access_level:'read',department_id:null,user_id:null}]);
});
it('creazione ed eliminazione di reparti, anche riservati, sono registrate',async()=>{
  for(const reserved of [false,true]){
    const id=checked(await owner.client.from('departments').insert({company_id:companyId,name:`Temporaneo ${reserved}`,is_reserved:reserved}).select().single()).id;
    checked(await owner.client.from('departments').delete().eq('id',id).select());
    const events=await sql`select event_type,actor_id::text,details from public.access_events where department_id=${id} order by occurred_at`;
    expect(events.map(e=>e.event_type)).toEqual(['department_created','department_deleted']);
    expect(events.every(e=>e.actor_id===owner.id&&e.details.reserved===reserved&&e.details.name===`Temporaneo ${reserved}`)).toBe(true);
  }
});
it('eliminare un reparto con accessi ai documenti registra ogni accesso tolto',async()=>{
  const id=checked(await owner.client.from('departments').insert({company_id:companyId,name:'Da chiudere'}).select().single()).id;
  expect((await setAccess([{kind:'department',department_id:id,access_level:'write'}])).error).toBeNull();
  checked(await manager.client.from('departments').delete().eq('id',id).select());
  expect(await stored()).toEqual([]);
  const [event]=await sql`select actor_id::text,details from public.access_events where document_id=${documentId} and event_type='document_access_removed' and department_id=${id}`;
  expect(event).toMatchObject({actor_id:manager.id,details:{cause:'department_deleted',department:'Da chiudere',access:{kind:'department',access_level:'write',department_id:id,user_id:null}}});
});
it('uscita dall’azienda: accessi personali e assegnazioni ai reparti riservati tolti e registrati',async()=>{
  const leaving=await person('log-leaving');users.push(leaving.id);
  checked(await admin.from('memberships').insert({company_id:companyId,user_id:leaving.id,role:'member'}).select());
  const reserved=checked(await owner.client.from('departments').insert({company_id:companyId,name:'Riservato uscita',is_reserved:true}).select().single()).id;
  checked(await owner.client.from('department_members').insert({company_id:companyId,department_id:reserved,user_id:leaving.id}).select());
  expect((await setAccess([{kind:'person',user_id:leaving.id}])).error).toBeNull();
  // L'amministratore non tocca il reparto riservato finché la persona resta in azienda.
  expect((await manager.client.from('department_members').delete().eq('department_id',reserved).eq('user_id',leaving.id)).error?.code).toBe('KM005');
  expect((await manager.client.from('department_members').insert({company_id:companyId,department_id:reserved,user_id:colleague.id})).error?.code).toBe('KM005');
  expect((await manager.client.from('memberships').delete().eq('company_id',companyId).eq('user_id',leaving.id)).error?.code).toBe('KM005');
  checked(await owner.client.from('memberships').delete().eq('company_id',companyId).eq('user_id',leaving.id).select());
  expect(checked(await owner.client.from('department_members').select('*').eq('department_id',reserved))).toEqual([]);
  const events=await sql`select event_type,actor_id::text,details from public.access_events where user_id=${leaving.id} and event_type in ('department_member_removed','document_access_removed') order by event_type`;
  expect(events.map(e=>e.event_type)).toEqual(['department_member_removed','document_access_removed']);
  expect(events.every(e=>e.actor_id===owner.id)).toBe(true);
  expect(events[1]?.details).toMatchObject({cause:'membership_removed',access:{kind:'person',user_id:leaving.id}});
});
it('un account eliminato lascia traccia degli accessi tolti',async()=>{
  const deleted=await person('log-deleted');users.push(deleted.id);
  checked(await admin.from('memberships').insert({company_id:companyId,user_id:deleted.id,role:'member'}).select());
  expect((await setAccess([{kind:'person',user_id:deleted.id}])).error).toBeNull();
  checked(await admin.auth.admin.deleteUser(deleted.id));
  const [event]=await sql`select details from public.access_events where user_id=${deleted.id} and event_type='document_access_removed'`;
  expect(event?.details).toMatchObject({cause:'membership_removed'});
});

it('il nome del reparto e della persona restano nella fotografia dopo una rinomina',async()=>{
  await sql`update public.profiles set display_name='Nome al momento' where id=${colleague.id}`;
  expect((await setAccess([{kind:'department',department_id:departmentId},{kind:'person',user_id:colleague.id}])).error).toBeNull();
  const before=await lastAccessEvent();
  checked(await owner.client.from('departments').update({name:'Nome successivo'}).eq('id',departmentId).select());
  await sql`update public.profiles set display_name='Persona rinominata' where id=${colleague.id}`;
  expect((await lastAccessEvent()).after).toEqual(before.after);
  expect(before.after).toEqual(expect.arrayContaining([expect.objectContaining({department_name:'Contabilità'}),expect.objectContaining({person_name:'Nome al momento'})]));
});
