import { unguardedPolicies } from '../policy-coverage';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anonymous, checked, cleanup, company, person, sql } from '../helpers';

let alice: Awaited<ReturnType<typeof person>>;
let bob: Awaited<ReturnType<typeof person>>;
let companyA: string;
let companyB: string;
const departmentB = randomUUID();
const invitationB = randomUUID();
const tables = ['companies', 'profiles', 'memberships', 'departments', 'department_members', 'invitations'] as const;
type Table = typeof tables[number];
const companyIds: string[] = [];
const userIds: string[] = [];

beforeAll(async () => {
  alice = await person('titolare-alfa'); userIds.push(alice.id);
  bob = await person('titolare-beta'); userIds.push(bob.id);
  companyA = await company(alice.id, 'Alfa Fantasia'); companyIds.push(companyA);
  companyB = await company(bob.id, 'Beta Fantasia'); companyIds.push(companyB);
  checked(await admin.from('departments').insert({ id: departmentB, company_id: companyB, name: 'Reparto riservato Beta' }).select());
  checked(await admin.from('department_members').insert({ company_id: companyB, department_id: departmentB, user_id: bob.id, is_head: true }).select());
  checked(await admin.from('invitations').insert({ id: invitationB, company_id: companyB, email: 'futuro@example.test', role: 'member', invited_by: bob.id }).select());
});
afterAll(async () => { await cleanup(companyIds, userIds); await sql.end(); });

function scope(table: Table) { return table === 'profiles' ? ['id', bob.id] as const : ['company_id', companyB] as const; }
function foreignInsert(table: Table): Record<string, unknown> {
  const rows = {
    companies: { company_id: companyB, name: 'Azienda abusiva' },
    profiles: { id: bob.id, display_name: 'Intruso' },
    memberships: { company_id: companyB, user_id: alice.id, role: 'admin' },
    departments: { company_id: companyB, name: 'Intruso' },
    department_members: { company_id: companyB, department_id: departmentB, user_id: alice.id, is_head: false },
    invitations: { company_id: companyB, email: 'intruso@example.test', invited_by: alice.id, role: 'owner' },
  };
  return rows[table];
}
function mutation(table: Table) {
  return { companies: { name: 'Violata' }, profiles: { display_name: 'Violata' }, memberships: { role: 'member' }, departments: { name: 'Violata' }, department_members: { is_head: false }, invitations: { role: 'owner' } }[table];
}
describe.each(tables)('isolamento %s', table => {
  it('non legge le righe dell’altra azienda', async () => {
    const [key, value] = scope(table);
    expect(checked(await alice.client.from(table).select('*').eq(key, value))).toEqual([]);
    expect(checked(await admin.from(table).select('*').eq(key, value)).length).toBeGreaterThan(0);
  });
  it('rifiuta inserimento fuori dal perimetro con RLS', async () => {
    const result = await alice.client.from(table).insert(foreignInsert(table));
    expect(result.error?.code).toBe('42501');
  });
  it('non modifica le righe dell’altra azienda', async () => {
    const [key, value] = scope(table);
    const before = checked(await admin.from(table).select('*').eq(key, value));
    const result = await alice.client.from(table).update(mutation(table)).eq(key, value).select();
    expect(result.error).toBeNull(); expect(result.data).toEqual([]);
    expect(checked(await admin.from(table).select('*').eq(key, value))).toEqual(before);
  });
  it('non cancella le righe dell’altra azienda', async () => {
    const [key, value] = scope(table);
    const before = checked(await admin.from(table).select('*').eq(key, value));
    const result = await alice.client.from(table).delete().eq(key, value).select();
    expect(result.error).toBeNull(); expect(result.data).toEqual([]);
    expect(checked(await admin.from(table).select('*').eq(key, value))).toEqual(before);
  });
});
it('copre ogni tabella pubblica e impone RLS e company_id NOT NULL', async () => {
  // profiles è identità globale: una persona può appartenere a più aziende.
  // Resta soggetta a RLS: propria identità o colleghi di aziende condivise.
  const exceptions = new Map([['profiles', 'Identità globale legata ad auth.users; appartenenza molti a molti in memberships.']]);
  const rows = await sql`select c.relname as name, c.relrowsecurity as rls,
    exists (select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='company_id' and a.attnotnull and not a.attisdropped) as tenant
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p') order by c.relname`;
  expect(rows.map(row => row.name).sort()).toEqual([...tables, 'agents', 'agent_versions', 'agent_restorations', 'documents', 'document_versions', 'document_access', 'access_events', 'document_chunks', 'agent_version_documents', 'conversations', 'conversation_members', 'conversation_agents', 'messages', 'message_sources', 'agent_executions', 'company_token_budgets', 'monthly_token_usage'].sort());
  for (const row of rows) { expect(row.rls, row.name).toBe(true); expect(row.tenant || exceptions.has(row.name), row.name).toBe(true); }
});
it('le viste pubbliche usano security_invoker e non esistono viste materializzate', async () => {
  const views = await sql`select c.relname as name, c.relkind as kind, coalesce(c.reloptions, '{}') as options
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('v','m')`;
  const unsafe = views.filter(view => view.kind === 'm' || !view.options.some((option: string) => /^security_invoker=(true|on|1)$/i.test(option)));
  expect(unsafe.map(view => view.name)).toEqual([]);
});
it('ogni USING e WITH CHECK richiama appartenenza, ruolo o auth.uid()', async () => {
  const policies = await sql<{tablename: string; policyname: string; qual: string | null; with_check: string | null}[]>`select tablename, policyname, qual, with_check from pg_policies where schemaname='public'`;
  expect(unguardedPolicies(policies)).toEqual([]);
});
it('anon non ha il privilegio di lettura su nessuna tabella', async () => {
  for (const table of [...tables, 'agents', 'agent_versions'] as const) {
    const result = await anonymous().from(table).select('*');
    expect(result.error?.code, table).toBe('42501'); expect(result.data, table).toBeNull();
  }
});
it('iscrizione pubblica disabilitata anche chiamando Auth direttamente', async () => {
  const result = await anonymous().auth.signUp({ email: `abusivo-${randomUUID()}@example.test`, password: alice.password });
  expect(result.error).not.toBeNull(); expect(result.data.user).toBeNull();
});
it('impedisce spostamento di una riga verso altra azienda', async () => {
  const row = checked(await alice.client.from('departments').insert({ company_id: companyA, name: 'Reparto Alfa' }).select().single());
  const result = await alice.client.from('departments').update({ company_id: companyB }).eq('id', row.id);
  expect(result.error).not.toBeNull();
  expect(checked(await admin.from('departments').select('company_id').eq('id', row.id).single()).company_id).toBe(companyA);
});
it('privilegi SQL non aggirano RLS con TRUNCATE o trigger', async () => {
  for (const table of [...tables, 'agents', 'agent_versions'] as const) {
    const [row] = await sql`select has_table_privilege('authenticated', ${'public.' + table}, 'TRUNCATE') as truncate,
      has_table_privilege('authenticated', ${'public.' + table}, 'TRIGGER') as trigger,
      has_table_privilege('anon', ${'public.' + table}, 'INSERT') as anonymous_insert`;
    expect(row).toEqual({ truncate: false, trigger: false, anonymous_insert: false });
  }
});
it('funzioni privilegiate hanno search_path fisso e accettazione non è anonima', async () => {
  const functions = await sql`select p.proname, p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.prosecdef`;
  expect(functions.length).toBeGreaterThan(0);
  for (const fn of functions) expect(fn.proconfig, fn.proname).toContain('search_path=""');
  const [access] = await sql`select has_function_privilege('anon','public.accept_invitation(uuid)','EXECUTE') as allowed`;
  expect(access?.allowed).toBe(false);
});
describe('admin in A e member in B non usa i privilegi di A su B', () => {
  let carol: Awaited<ReturnType<typeof person>>;
  const departmentA = randomUUID();
  const invitationA = randomUUID();
  beforeAll(async () => {
    carol = await person('admin-alfa-membro-beta'); userIds.push(carol.id);
    checked(await admin.from('memberships').insert([{ company_id: companyA, user_id: carol.id, role: 'admin' }, { company_id: companyB, user_id: carol.id, role: 'member' }]).select());
    checked(await admin.from('departments').insert({ id: departmentA, company_id: companyA, name: 'Reparto Alfa condiviso' }).select());
    checked(await admin.from('department_members').insert({ company_id: companyA, department_id: departmentA, user_id: carol.id }).select());
    checked(await admin.from('invitations').insert({ id: invitationA, company_id: companyA, email: 'alfa-condiviso@example.test', role: 'member', invited_by: alice.id }).select());
  });
  function insertInB(table: Table): Record<string, unknown> {
    const rows = {
      companies: { company_id: randomUUID(), name: 'Azienda abusiva' },
      profiles: { id: bob.id, email: 'intruso@example.test', display_name: 'Intruso' },
      memberships: { company_id: companyB, user_id: alice.id, role: 'admin' },
      departments: { company_id: companyB, name: 'Reparto abusivo' },
      department_members: { company_id: companyB, department_id: departmentB, user_id: carol.id, is_head: false },
      invitations: { company_id: companyB, email: 'abusivo-multi@example.test', invited_by: carol.id, role: 'member' },
    };
    return rows[table];
  }
  it.each(tables)('non inserisce righe di B in %s', async table => {
    expect((await carol.client.from(table).insert(insertInB(table))).error?.code).toBe('42501');
  });
  it.each(tables)('non modifica righe di B in %s', async table => {
    const [key, value] = scope(table);
    const before = checked(await admin.from(table).select('*').eq(key, value));
    const result = await carol.client.from(table).update(mutation(table)).eq(key, value).select();
    expect(result.data ?? []).toEqual([]);
    expect(checked(await admin.from(table).select('*').eq(key, value))).toEqual(before);
  });
  it.each(tables)('non cancella righe di B in %s', async table => {
    const [key, value] = scope(table);
    const before = checked(await admin.from(table).select('*').eq(key, value));
    const result = await carol.client.from(table).delete().eq(key, value).select();
    expect(result.data ?? []).toEqual([]);
    expect(checked(await admin.from(table).select('*').eq(key, value))).toEqual(before);
  });
  // companies e profiles non hanno un company_id da spostare: le loro modifiche sono coperte sopra.
  const moves = {
    memberships: () => carol.client.from('memberships').update({ company_id: companyB, role: 'admin' }).eq('company_id', companyA).eq('user_id', carol.id),
    departments: () => carol.client.from('departments').update({ company_id: companyB }).eq('id', departmentA),
    department_members: () => carol.client.from('department_members').update({ company_id: companyB, department_id: departmentB }).eq('department_id', departmentA).eq('user_id', carol.id),
    invitations: () => carol.client.from('invitations').update({ company_id: companyB }).eq('id', invitationA),
  };
  const remaining = {
    memberships: () => admin.from('memberships').select('company_id').eq('company_id', companyA).eq('user_id', carol.id),
    departments: () => admin.from('departments').select('company_id').eq('id', departmentA),
    department_members: () => admin.from('department_members').select('company_id').eq('department_id', departmentA).eq('user_id', carol.id),
    invitations: () => admin.from('invitations').select('company_id').eq('id', invitationA),
  };
  it.each(Object.keys(moves) as (keyof typeof moves)[])('non sposta righe di A verso B in %s', async table => {
    await moves[table]();
    expect(checked(await remaining[table]())).toEqual([{ company_id: companyA }]);
  });
});
