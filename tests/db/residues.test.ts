import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { admin, anonymous, checked, cleanup, company, person, sql } from '../helpers';
import { unguardedPolicies } from '../policy-coverage';
type Person = Awaited<ReturnType<typeof person>>;
let owner: Person, manager: Person, head: Person, editor: Person;
let companyId: string;
const users: string[] = [], companies: string[] = [];
beforeAll(async () => {
  [owner, manager, head, editor] = await Promise.all(['res-owner', 'res-admin', 'res-head', 'res-editor'].map(async label => { const p = await person(label); users.push(p.id); return p; })) as [Person, Person, Person, Person];
  companyId = await company(owner.id, 'Residui Fantasia'); companies.push(companyId);
  checked(await admin.from('memberships').insert([{company_id: companyId, user_id: manager.id, role: 'admin'}, {company_id: companyId, user_id: head.id, role: 'department_head'}, {company_id: companyId, user_id: editor.id, role: 'member'}]).select());
});
afterAll(async () => { await cleanup(companies, users); await sql.end(); });
async function agent(actor = owner) {
  const id = checked(await actor.client.rpc('create_agent', {target_company: companyId, agent_name: 'Prova', agent_role: 'Controllo'}));
  const version = checked(await actor.client.from('agent_versions').select('*').eq('agent_id', id).single());
  return {target_company: companyId, target_agent: id, target_version: version.id};
}
async function fingerprint(target: Awaited<ReturnType<typeof agent>>, actor = owner) {
  return checked(await actor.client.rpc('agent_version_fingerprint', {target_company: target.target_company, target_version: target.target_version}));
}
async function publish(target: Awaited<ReturnType<typeof agent>>, actor = owner) {
  return actor.client.rpc('publish_agent_version', {...target, expected_fingerprint: await fingerprint(target, actor)});
}
it('amministratore e capo reparto non concedono il permesso ad altri', async () => {
  for (const actor of [manager, head]) {
    const result = await actor.client.from('memberships').update({can_manage_agents: true}).eq('company_id', companyId).eq('user_id', editor.id).select();
    await owner.client.from('memberships').update({can_manage_agents: false}).eq('company_id', companyId).eq('user_id', editor.id);
    expect(result.error !== null || result.data?.length === 0).toBe(true);
  }
});
it('la concessione registra titolare e data, non falsificabili dal destinatario', async () => {
  const row = checked(await owner.client.from('memberships').update({can_manage_agents: true}).eq('company_id', companyId).eq('user_id', editor.id).select().single());
  expect(row.agent_permission_granted_by).toBe(owner.id);
  expect(row.agent_permission_granted_at).toBeTruthy();
});
it('un autore si elimina e le versioni pubblicate restano senza autore', async () => {
  const author = await person('autore-eliminabile'); users.push(author.id);
  checked(await admin.from('memberships').insert({company_id: companyId, user_id: author.id, role: 'member'}).select());
  checked(await owner.client.from('memberships').update({can_manage_agents: true}).eq('company_id', companyId).eq('user_id', author.id).select());
  const target = await agent(author);
  // Firma precedente, per mostrare anche il difetto della FK prima della migrazione.
  const old = await author.client.rpc('publish_agent_version', target);
  if (old.error) expect((await publish(target, author)).error).toBeNull();
  const removed = await admin.auth.admin.deleteUser(author.id);
  expect(removed.error).toBeNull();
  const row = checked(await owner.client.from('agent_versions').select('*').eq('id', target.target_version).single());
  expect(row).toMatchObject({created_by: null, published_by: null, status: 'published'});
  expect((await sql`select created_by from public.agents where id=${target.target_agent}`)[0]?.created_by).toBeNull();
});
it('nomina aperta fa attendere la retrocessione, che riceve KM003', async () => {
  const dep = checked(await owner.client.from('departments').insert({company_id: companyId, name: 'Corsa inversa'}).select().single());
  let request: Promise<{error: {code: string} | null}> | undefined;
  await sql.begin(async tx => {
    await tx`insert into public.department_members(company_id,department_id,user_id,is_head) values(${companyId},${dep.id},${head.id},true)`;
    request = Promise.resolve(owner.client.from('memberships').update({role: 'member'}).eq('company_id', companyId).eq('user_id', head.id));
    await Promise.race([request, new Promise(resolve => setTimeout(resolve, 200))]);
  });
  expect((await request)?.error?.code).toBe('KM003');
});
it('il servizio non può inserire versioni pubblicate né numeri arbitrari', async () => {
  for (const patch of [{status: 'published', published_at: new Date().toISOString(), published_by: owner.id}, {version_number: 80}]) {
    const target = await agent();
    // La bozza esistente è pubblicata per liberare l'indice univoco.
    const old = await owner.client.rpc('publish_agent_version', target);
    if (old.error) expect((await publish(target)).error).toBeNull();
    const result = await admin.from('agent_versions').insert({company_id: companyId, agent_id: target.target_agent, version_number: 2, created_by: owner.id, ...patch});
    expect(result.error?.code).toBe('KA005');
  }
});
it('il servizio non ha TRUNCATE; solo release scrive lo stato nel catalogo', async () => {
  const privileges = await sql`select has_table_privilege('service_role','public.agents','TRUNCATE') a, has_table_privilege('service_role','public.agent_versions','TRUNCATE') v`;
  expect(privileges[0]).toMatchObject({a: false, v: false});
  const functions = await sql`select n.nspname||'.'||p.proname as name, p.prosrc as source from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'`;
  const writers = functions.filter(row => /update\s+(?:public\.)?agent_versions\b[^;]*\bset\b[^;]*\bstatus\s*=/i.test(row.source));
  expect(writers.map(row => row.name)).toEqual(['private.release_agent_version']);
});
it('due gestori non pubblicano una bozza cambiata dopo la lettura', async () => {
  const target = await agent();
  const seen = await fingerprint(target);
  checked(await editor.client.from('agent_versions').update({instructions: 'Modifica del secondo gestore'}).eq('id', target.target_version).select());
  expect((await owner.client.rpc('publish_agent_version', {...target, expected_fingerprint: seen})).error?.code).toBe('KA006');
  expect((await publish(target)).error).toBeNull();
});
it('ritiro registra autore, data e versioni, nuova bozza ha nota vuota', async () => {
  const target = await agent();
  checked(await owner.client.from('agent_versions').update({change_note: 'Prima nota'}).eq('id', target.target_version).select());
  expect((await publish(target)).error).toBeNull();
  const next = checked(await owner.client.rpc('create_agent_draft', {target_company: companyId, target_agent: target.target_agent}));
  expect(checked(await owner.client.from('agent_versions').select('change_note').eq('id', next).single()).change_note).toBe('');
  expect((await publish({...target, target_version: next})).error).toBeNull();
  expect((await owner.client.rpc('restore_agent_version', target)).error).toBeNull();
  const event = checked(await owner.client.from('agent_restorations').select('*').eq('agent_id', target.target_agent).single());
  expect(event).toMatchObject({from_version_id: next, to_version_id: target.target_version, restored_by: owner.id});
  expect(event.restored_at).toBeTruthy();
});
it.each(['private.is_member(company_id) OR true', 'private.is_member(company_id) OR 1=1', 'auth.uid() IS NOT NULL'])('sentinella rifiuta %s', expression => {
  const p = {tablename: 'probe', policyname: 'probe', qual: expression, with_check: null};
  expect(unguardedPolicies([p])).toEqual([p]);
});
it('revoca elimina anche invitato confermato senza password scelta', async () => {
  const email = `revocato-${randomBytes(8).toString('hex')}@example.test`;
  const link = checked(await admin.auth.admin.generateLink({type: 'invite', email})); if (!link.user || !link.properties) throw new Error('Invito non creato'); users.push(link.user.id);
  const invite = checked(await owner.client.from('invitations').insert({company_id: companyId, invited_by: owner.id, email, role: 'member'}).select().single());
  checked(await anonymous().auth.verifyOtp({type: 'invite', token_hash: link.properties.hashed_token}));
  checked(await owner.client.from('invitations').delete().eq('id', invite.id).select());
  expect(await sql`select id from auth.users where id=${link.user.id}`).toHaveLength(0);
});
it('password e conferma simultanee consumano il segnaposto quando esiste appartenenza', async () => {
  const email = `simultaneo-${randomBytes(8).toString('hex')}@example.test`;
  const link = checked(await admin.auth.admin.generateLink({type: 'invite', email})); if (!link.user || !link.properties) throw new Error('Invito non creato'); users.push(link.user.id);
  checked(await admin.from('memberships').insert({company_id: companyId, user_id: link.user.id, role: 'member'}).select());
  await sql`update auth.users set encrypted_password=crypt(${randomBytes(24).toString('hex')},gen_salt('bf')), email_confirmed_at=now() where id=${link.user.id}`;
  expect(await sql`select user_id from private.pending_passwords where user_id=${link.user.id}`).toHaveLength(0);
});
it('gestore legge origine e modifica scheda, altri non leggono versioni annidate', async () => {
  const target = await agent();
  expect(checked(await owner.client.rpc('agent_origin', {target_company: companyId, target_agent: target.target_agent}))).toBe('custom');
  expect(checked(await owner.client.from('agents').update({name: 'Nuovo nome', role: 'Nuovo ruolo', description: 'Nuova descrizione'}).eq('id', target.target_agent).select('name').single()).name).toBe('Nuovo nome');
  expect((await publish(target)).error).toBeNull();
  const rows = checked(await manager.client.from('agents').select('id,agent_versions(*)').eq('id', target.target_agent));
  expect(rows).toEqual([{id: target.target_agent, agent_versions: []}]);
});
