import {afterAll,beforeAll,expect,it} from 'vitest';
import {admin,checked,cleanup,company,person,sql} from '../helpers';
type Person=Awaited<ReturnType<typeof person>>;
let owner:Person, manager:Person, colleague:Person, member:Person, companyId:string;
const users:string[]=[];
beforeAll(async()=>{
  [owner,manager,colleague,member]=await Promise.all(['audit-owner','audit-admin','audit-colleague','audit-member'].map(async label=>{const user=await person(label);users.push(user.id);return user;})) as [Person,Person,Person,Person];
  companyId=await company(owner.id,'Registro Fantasia');
  for(const [user,role] of [[manager,'admin'],[colleague,'admin'],[member,'member']] as const) checked(await admin.from('memberships').insert({company_id:companyId,user_id:user.id,role}).select());
});
afterAll(async()=>{await cleanup([companyId],users);await sql.end();});
async function department(reserved=false){return checked(await owner.client.from('departments').insert({company_id:companyId,name:crypto.randomUUID(),is_reserved:reserved}).select().single()).id as string;}
function assign(actor:Person,id:string,target:Person,isHead=false){return actor.client.from('department_members').upsert({company_id:companyId,department_id:id,user_id:target.id,is_head:isHead}).select();}
it.each([false,true])('amministratore non si assegna, nomina o rimuove da reparto riservato=%s',async reserved=>{
  const id=await department(reserved);
  expect((await assign(manager,id,manager)).error?.code).toBe('KM004');
  checked(await assign(owner,id,manager));
  expect((await assign(manager,id,manager,true)).error?.code).toBe('KM004');
  expect((await manager.client.from('department_members').delete().eq('department_id',id).eq('user_id',manager.id)).error?.code).toBe('KM004');
});
it('amministratore assegna altri solo nei reparti non riservati',async()=>{
  const normal=await department();const reserved=await department(true);
  checked(await assign(manager,normal,colleague,true));
  expect((await assign(manager,reserved,colleague)).error?.code).toBe('KM005');
  checked(await assign(owner,reserved,colleague));
  expect((await assign(manager,reserved,colleague,true)).error?.code).toBe('KM005');
  expect((await manager.client.from('department_members').delete().eq('department_id',reserved).eq('user_id',colleague.id)).error?.code).toBe('KM005');
});
it('solo il titolare rende riservato un reparto, mantenendo le persone presenti',async()=>{
  const id=await department();checked(await assign(owner,id,member));
  expect((await manager.client.from('departments').update({is_reserved:true}).eq('id',id)).error?.code).toBe('KM005');
  checked(await owner.client.from('departments').update({is_reserved:true}).eq('id',id).select());
  expect(checked(await owner.client.from('department_members').select('*').eq('department_id',id))).toHaveLength(1);
  expect((await manager.client.from('departments').update({is_reserved:false}).eq('id',id)).error?.code).toBe('KM005');
  checked(await owner.client.from('departments').update({is_reserved:false}).eq('id',id).select());
  expect((await manager.client.from('departments').insert({company_id:companyId,name:'Riservato abusivo',is_reserved:true})).error?.code).toBe('KM005');
});
it('ogni assegnazione, nomina, rimozione e permesso agenti registra attore e destinatario',async()=>{
  const id=await department();checked(await assign(manager,id,colleague));checked(await assign(owner,id,colleague,true));
  checked(await manager.client.from('department_members').delete().eq('department_id',id).eq('user_id',colleague.id).select());
  // Anche la creazione del reparto è registrata: qui contano solo le assegnazioni.
  const events=checked(await owner.client.from('access_events').select('*').eq('department_id',id).like('event_type','department_member_%').order('occurred_at'));
  expect(events.map(e=>[e.event_type,e.actor_id,e.user_id])).toEqual([
    ['department_member_added',manager.id,colleague.id],['department_member_changed',owner.id,colleague.id],['department_member_removed',manager.id,colleague.id],
  ]);
  for(const enabled of [true,false]) checked(await owner.client.from('memberships').update({can_manage_agents:enabled}).eq('company_id',companyId).eq('user_id',member.id).select());
  const grants=checked(await owner.client.from('access_events').select('*').eq('user_id',member.id).in('event_type',['agent_permission_granted','agent_permission_revoked']).order('occurred_at'));
  expect(grants.map(e=>[e.event_type,e.actor_id])).toEqual([['agent_permission_granted',owner.id],['agent_permission_revoked',owner.id]]);
});
it('registro leggibile solo al titolare e immutabile anche tramite servizio',async()=>{
  expect(checked(await owner.client.from('access_events').select('*').eq('company_id',companyId)).length).toBeGreaterThan(0);
  for(const actor of [manager,member]) expect(checked(await actor.client.from('access_events').select('*').eq('company_id',companyId))).toEqual([]);
  for(const client of [owner.client,admin]){
    expect((await client.from('access_events').insert({company_id:companyId,event_type:'agent_permission_granted'})).error?.code).toBe('42501');
    expect((await client.from('access_events').update({event_type:'agent_permission_revoked'}).eq('company_id',companyId)).error?.code).toBe('42501');
    expect((await client.from('access_events').delete().eq('company_id',companyId)).error?.code).toBe('42501');
  }
  await expect(sql`delete from public.access_events where company_id=${companyId}`).rejects.toMatchObject({code:'KM006'});
});

it('reparto reso riservato durante un’assegnazione blocca l’amministratore',async()=>{
  const id=await department();
  let pending:Promise<Awaited<ReturnType<typeof assign>>>|undefined;
  await sql.begin(async tx=>{
    await tx`select set_config('request.jwt.claim.sub',${owner.id},true)`;
    await tx`update public.departments set is_reserved=true where id=${id}`;
    pending=Promise.resolve(assign(manager,id,member));
    await Promise.race([pending,new Promise(resolve=>setTimeout(resolve,200))]);
  });
  expect((await pending)?.error?.code).toBe('KM005');
});
it('registro conserva gli eventi dopo la cancellazione di una persona',async()=>{
  const departing=await person('audit-departing');users.push(departing.id);
  checked(await admin.from('memberships').insert({company_id:companyId,user_id:departing.id,role:'member'}).select());
  const id=await department();checked(await assign(owner,id,departing));
  checked(await admin.auth.admin.deleteUser(departing.id));
  const events=checked(await owner.client.from('access_events').select('*').eq('user_id',departing.id).order('occurred_at'));
  expect(events.map(e=>e.event_type)).toEqual(['department_member_added','department_member_removed']);
  expect(events[0].actor_id).toBe(owner.id);
});
it('nessun ruolo API tronca il registro o richiama la funzione di scrittura',async()=>{
  const rows=await sql`select role,has_table_privilege(role,'public.access_events','TRUNCATE') as truncate,
    has_function_privilege(role,'private.record_access_event(uuid,text,uuid,uuid,uuid,jsonb)','EXECUTE') as write
    from unnest(array['anon','authenticated','service_role']) role`;
  expect(rows.every(row=>!row.truncate&&!row.write)).toBe(true);
});
