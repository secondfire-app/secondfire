import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { admin, anonymous, checked, cleanup, company, person, sql } from '../helpers';
type Person = Awaited<ReturnType<typeof person>>;
let owner: Person, manager: Person, member: Person, editor: Person, outsider: Person;
let companyA: string, companyB: string, agentId: string, versionOne: string, versionTwo: string;
const users: string[] = [], companies: string[] = [];
const card = 'id, company_id, name, role, description';
const target = () => ({ target_company: companyA, target_agent: agentId });
async function versions(client = owner.client) { return checked(await client.from('agent_versions').select('*').eq('agent_id', agentId).order('version_number')); }
async function release(version: string, restore = false, client = owner.client) {
  const fingerprint = restore ? null : (await client.rpc('agent_version_fingerprint', {target_company: companyA, target_version: version})).data;
  return client.rpc(restore ? 'restore_agent_version' : 'publish_agent_version', { ...target(), target_version: version, ...(!restore ? {expected_fingerprint: fingerprint ?? ''} : {}) });
}
beforeAll(async () => {
  [owner, manager, member, editor, outsider] = await Promise.all(['owner-agent', 'admin-agent', 'member-agent', 'editor-agent', 'outside-agent'].map(async name => { const p = await person(name); users.push(p.id); return p; })) as [Person, Person, Person, Person, Person];
  companyA = await company(owner.id, 'Officina Fantasia'); companies.push(companyA);
  companyB = await company(outsider.id, 'Officina Separata'); companies.push(companyB);
  checked(await admin.from('memberships').insert([
    {company_id: companyA, user_id: manager.id, role: 'admin', can_manage_agents: false},
    {company_id: companyA, user_id: member.id, role: 'member', can_manage_agents: false},
    {company_id: companyA, user_id: editor.id, role: 'member', can_manage_agents: false},
    {company_id: companyB, user_id: editor.id, role: 'member', can_manage_agents: false},
  ]).select());
  checked(await owner.client.from('memberships').update({can_manage_agents: true}).eq('company_id', companyA).eq('user_id', editor.id).select());
});
afterAll(async () => { await cleanup(companies, users); await sql.end(); });
it('membro e amministratore senza permesso non creano agenti', async () => {
  for (const user of [member, manager]) expect((await user.client.rpc('create_agent', {target_company: companyA, agent_name: 'Abusivo', agent_role: 'Ruolo'})).error?.code).toBe('42501');
});
it('solo il titolare concede e toglie il permesso', async () => {
  for (const actor of [member, editor]) {
    expect(checked(await actor.client.from('memberships').update({can_manage_agents: true}).eq('company_id', companyA).eq('user_id', member.id).select())).toEqual([]);
  }
  for (const actor of [owner]) {
    for (const enabled of [true, false]) {
      expect(checked(await actor.client.from('memberships').update({can_manage_agents: enabled}).eq('company_id', companyA).eq('user_id', member.id).select().single()).can_manage_agents).toBe(enabled);
    }
  }
});
it('un amministratore non si concede da solo il permesso sui contenuti', async () => {
  const result = await manager.client.from('memberships').update({can_manage_agents: true}).eq('company_id', companyA).eq('user_id', manager.id);
  // Ripristino della fixture anche quando la prova fallisce sul codice precedente.
  await owner.client.from('memberships').update({can_manage_agents: false}).eq('company_id', companyA).eq('user_id', manager.id);
  expect(result.error?.code).toBe('KA007');
});
it('il titolare crea con nome e ruolo, origine custom e prima bozza', async () => {
  agentId = checked(await owner.client.rpc('create_agent', {target_company: companyA, agent_name: 'Paolo', agent_role: 'Commerciale'}));
  const rows = await versions();
  expect(rows).toHaveLength(1); versionOne = rows[0].id;
  expect(rows[0]).toMatchObject({version_number: 1, status: 'draft', instructions: '', model_level: 'standard', created_by: owner.id});
  expect(checked(await admin.from('agents').select('*').eq('id', agentId).single()).origin).toBe('custom');
});
it('senza pubblicata la scheda è invisibile; nessuna API espone istruzioni o bozze ai non autorizzati', async () => {
  for (const user of [member, manager, outsider]) {
    expect(checked(await user.client.from('agents').select(card).eq('id', agentId))).toEqual([]);
    expect(await versions(user.client)).toEqual([]);
    expect(checked(await user.client.from('agent_versions').select('instructions').eq('id', versionOne))).toEqual([]);
    expect(checked(await user.client.from('agent_versions').update({instructions: 'Abuso'}).eq('id', versionOne).select())).toEqual([]);
    expect((await release(versionOne, false, user.client)).error?.code).toBe('42501');
    expect((await user.client.rpc('create_agent_draft', target())).error?.code).toBe('42501');
  }
});
it('chi ha permesso salva la bozza e pubblica dalla sola funzione', async () => {
  checked(await editor.client.from('agent_versions').update({instructions: 'Controlla ogni preventivo.', model_level: 'advanced', change_note: 'Prima versione'}).eq('id', versionOne).select().single());
  expect((await editor.client.from('agent_versions').update({status: 'published'}).eq('id', versionOne)).error?.code).toBe('42501');
  expect((await release(versionOne, false, editor.client)).error).toBeNull();
  expect((await versions())[0]).toMatchObject({status: 'published', published_by: editor.id});
});
it('gli altri leggono solo la scheda pubblicata, mai le versioni o altri metadati', async () => {
  for (const user of [member, manager]) {
    expect(checked(await user.client.from('agents').select(card).eq('id', agentId))).toHaveLength(1);
    expect((await user.client.from('agents').select('created_by').eq('id', agentId)).error?.code).toBe('42501');
    expect(await versions(user.client)).toEqual([]);
  }
});
it.each(['instructions', 'model_level', 'change_note'])('pubblicata immutabile anche con API diretta: %s', async key => {
  const value = key === 'model_level' ? 'standard' : 'Alterata';
  for (const client of [owner.client, admin]) expect((await client.from('agent_versions').update({[key]: value}).eq('id', versionOne)).error?.code).toBe('KA002');
});
it('le versioni non si cancellano e le identità non si spostano', async () => {
  expect((await owner.client.from('agent_versions').delete().eq('id', versionOne)).error?.code).toBe('42501');
  expect((await admin.from('agent_versions').delete().eq('id', versionOne)).error?.code).toBe('KA003');
  expect((await admin.from('agent_versions').update({company_id: companyB}).eq('id', versionOne)).error?.code).toBe('KA002');
});
it('bozza successiva copia la pubblicata, è unica anche con richieste concorrenti', async () => {
  const results = await Promise.all([owner, editor].map(user => user.client.rpc('create_agent_draft', target())));
  versionTwo = checked(results[0]!); expect(checked(results[1]!)).toBe(versionTwo);
  const rows = await versions();
  expect(rows.filter(row => row.status === 'draft')).toHaveLength(1);
  expect(rows.find(row => row.id === versionTwo)).toMatchObject({version_number: 2, instructions: 'Controlla ogni preventivo.', model_level: 'advanced', change_note: ''});
});
it('pubblicazioni concorrenti sono atomiche e lasciano una sola pubblicata', async () => {
  checked(await owner.client.from('agent_versions').update({instructions: 'Seconda versione', change_note: 'Controlli ampliati'}).eq('id', versionTwo).select());
  const results = await Promise.all([release(versionTwo), release(versionTwo)]);
  expect(results.filter(result => !result.error)).toHaveLength(1);
  const rows = await versions();
  expect(rows.map(row => row.status)).toEqual(['previous', 'published']);
});
it('ritiri concorrenti tornano alla prima senza cancellare lo storico', async () => {
  const results = await Promise.all([release(versionOne, true), release(versionOne, true)]);
  expect(results.filter(result => !result.error)).toHaveLength(1);
  expect((await versions()).map(row => row.status)).toEqual(['published', 'previous']);
  expect((await owner.client.from('agent_versions').update({instructions: 'Alterata'}).eq('id', versionTwo)).error?.code).toBe('KA002');
});
it('pubblicazione e ritiro concorrenti mantengono una sola pubblicata', async () => {
  const draft = checked(await owner.client.rpc('create_agent_draft', target()));
  const results = await Promise.all([release(draft), release(versionTwo, true)]);
  expect(results.every(result => !result.error)).toBe(true);
  expect((await versions()).filter(row => row.status === 'published')).toHaveLength(1);
});
it('indici impediscono due bozze o due pubblicate anche fuori dalle funzioni', async () => {
  for (const status of ['draft', 'published']) {
    if (status === 'draft') checked(await owner.client.rpc('create_agent_draft', target()));
    const source = (await versions()).find(row => row.status === status)!;
    expect((await admin.from('agent_versions').insert({...source, id: randomUUID(), version_number: 90})).error?.code).toBe('KA005');
  }
});
it('separazione delle tabelle e funzioni, anche per la persona in due aziende', async () => {
  const foreignAgent = checked(await outsider.client.rpc('create_agent', {target_company: companyB, agent_name: 'Riservato', agent_role: 'Altro'}));
  const foreignVersion = checked(await outsider.client.from('agent_versions').select('id').eq('agent_id', foreignAgent).single()).id;
  for (const user of [owner, editor]) {
    expect(checked(await user.client.from('agents').select(card).eq('company_id', companyB))).toEqual([]);
    expect(checked(await user.client.from('agent_versions').select('*').eq('company_id', companyB))).toEqual([]);
    for (const fn of ['create_agent_draft', 'publish_agent_version', 'restore_agent_version']) {
      const args = fn === 'create_agent_draft' ? {target_company: companyB, target_agent: foreignAgent} : {target_company: companyB, target_agent: foreignAgent, target_version: foreignVersion, ...(fn === 'publish_agent_version' ? {expected_fingerprint: ''} : {})};
      expect((await user.client.rpc(fn, args)).error?.code).toBe('42501');
    }
    expect((await user.client.rpc('create_agent', {target_company: companyB, agent_name: 'Abuso', agent_role: 'Altro'})).error?.code).toBe('42501');
    expect((await user.client.rpc('create_agent_draft', {target_company: companyA, target_agent: foreignAgent})).error?.code).toBe('42501');
    expect((await user.client.from('agents').insert({company_id: companyB, name: 'Abuso', role: 'Altro', created_by: user.id})).error?.code).toBe('42501');
    expect(checked(await user.client.from('agents').update({name: 'Abuso'}).eq('id', foreignAgent).select('id'))).toEqual([]);
    expect((await user.client.from('agents').delete().eq('id', foreignAgent)).error?.code).toBe('42501');
    expect((await user.client.from('agent_versions').insert({company_id: companyB, agent_id: foreignAgent, version_number: 99, created_by: user.id})).error?.code).toBe('42501');
    expect(checked(await user.client.from('agent_versions').update({instructions: 'Abuso'}).eq('id', foreignVersion).select())).toEqual([]);
    expect((await user.client.from('agent_versions').delete().eq('id', foreignVersion)).error?.code).toBe('42501');
  }
  expect((await admin.from('agent_versions').insert({company_id: companyA, agent_id: foreignAgent, version_number: 99, created_by: owner.id})).error?.code).toBe('23503');
});
it('anon non legge tabelle né chiama funzioni dell’officina', async () => {
  for (const table of ['agents', 'agent_versions']) expect((await anonymous().from(table).select('*')).error?.code).toBe('42501');
  expect((await anonymous().rpc('create_agent', {target_company: companyA, agent_name: 'Anonimo', agent_role: 'Altro'})).error?.code).toBe('42501');
});
it('un rifiuto del controllo di pubblicazione lascia intatta la versione corrente', async () => {
  // La sostituzione è limitata a una transazione e viene sempre annullata.
  await expect(sql.begin(async tx => {
    await tx`create or replace function private.agent_version_can_publish(target_company uuid, target_agent uuid, target_version uuid) returns boolean language sql stable set search_path = '' as 'select false'`;
    await tx`select set_config('request.jwt.claim.sub', ${owner.id}, true)`;
    const draft = (await tx`select id from public.agent_versions where agent_id=${agentId} and status='draft'`)[0]!;
    await tx`select public.publish_agent_version(${companyA}, ${agentId}, ${draft.id}, private.agent_version_fingerprint(${companyA},${draft.id}))`;
  })).rejects.toMatchObject({code: 'KA004'});
  expect((await versions()).filter(row => row.status === 'published')).toHaveLength(1);
});
it('lo storico non si cancella neppure eliminando l’azienda con la chiave di servizio', async () => {
  expect((await admin.from('companies').delete().eq('company_id', companyA)).error?.code).toBe('KA003');
  expect((await versions()).length).toBeGreaterThan(0);
});
