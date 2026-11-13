import { afterAll, beforeAll, expect, it } from 'vitest';
import { admin, checked, cleanup, company, person, sql } from '../helpers';
// Un reparto ha al più un capo, scelto fra capi reparto, amministratori e titolari.
type Person = Awaited<ReturnType<typeof person>>;
type Role = 'owner' | 'admin' | 'department_head' | 'member';
let owner: Person;
let companyId: string;
const companyIds: string[] = [];
const userIds: string[] = [];
async function joined(label: string, role: Role) {
  const user = await person(label); userIds.push(user.id);
  checked(await admin.from('memberships').insert({ company_id: companyId, user_id: user.id, role }).select());
  return user;
}
async function department(name: string) {
  return checked(await owner.client.from('departments').insert({ company_id: companyId, name }).select().single()).id;
}
function assign(departmentId: string, userId: string, isHead: boolean) {
  return owner.client.from('department_members').upsert({ company_id: companyId, department_id: departmentId, user_id: userId, is_head: isHead }).select();
}
beforeAll(async () => {
  owner = await person('titolare-reparti'); userIds.push(owner.id);
  companyId = await company(owner.id, 'Reparti Fantasia'); companyIds.push(companyId);
});
afterAll(async () => { await cleanup(companyIds, userIds); await sql.end(); });

it('un reparto non ha due capi', async () => {
  const departmentId = await department('Un solo capo');
  const first = await joined('primo-capo', 'department_head');
  const second = await joined('secondo-capo', 'department_head');
  checked(await assign(departmentId, first.id, true));
  expect((await assign(departmentId, second.id, true)).error?.code).toBe('KM002');
  checked(await assign(departmentId, second.id, false));
  expect(checked(await admin.from('department_members').select('user_id').eq('department_id', departmentId).eq('is_head', true))).toEqual([{ user_id: first.id }]);
});
it('l’indice unico protegge anche le scritture con la chiave di servizio', async () => {
  const [index] = await sql`select pg_get_indexdef(indexrelid) as definition from pg_index where indrelid = 'public.department_members'::regclass and indisunique and indpred is not null`;
  expect(index?.definition).toMatch(/\(company_id, department_id\) WHERE is_head/);
});
it('un membro non può essere indicato come capo', async () => {
  const departmentId = await department('Capo non ammesso');
  const plain = await joined('membro-semplice', 'member');
  expect((await assign(departmentId, plain.id, true)).error?.code).toBe('KM001');
  checked(await assign(departmentId, plain.id, false));
  const promoted = await owner.client.from('department_members').update({ is_head: true }).eq('department_id', departmentId).eq('user_id', plain.id).select();
  expect(promoted.error?.code).toBe('KM001');
});
it.each(['department_head', 'admin', 'owner'] as const)('%s può essere capo', async role => {
  const departmentId = await department(`Capo ${role}`);
  const head = role === 'owner' ? owner : await joined(`capo-${role}`, role);
  checked(await assign(departmentId, head.id, true));
});
it('un capo non diventa membro semplice finché guida un reparto', async () => {
  const departmentId = await department('Capo da retrocedere');
  const head = await joined('capo-da-retrocedere', 'department_head');
  checked(await assign(departmentId, head.id, true));
  const result = await owner.client.from('memberships').update({ role: 'member' }).eq('company_id', companyId).eq('user_id', head.id).select();
  expect(result.error?.code).toBe('KM003');
});

it('rimuovere un capo dall’azienda elimina tutte le sue assegnazioni', async () => {
  const head = await joined('capo-rimosso', 'department_head');
  const departmentId = await department('Uscita del capo');
  checked(await assign(departmentId, head.id, true));
  checked(await owner.client.from('memberships').delete().eq('company_id', companyId).eq('user_id', head.id).select());
  expect(checked(await admin.from('department_members').select('*').eq('user_id', head.id))).toEqual([]);
});
it('tolto l’incarico di capo si può retrocedere a membro', async () => {
  const head = await joined('ex-capo', 'department_head');
  const departmentId = await department('Ex capo');
  checked(await assign(departmentId, head.id, true));
  checked(await assign(departmentId, head.id, false));
  expect((await owner.client.from('memberships').update({ role: 'member' }).eq('company_id', companyId).eq('user_id', head.id)).error).toBeNull();
});
it('nomina concorrente attende la retrocessione e rifiuta un capo membro', async () => {
  const head = await joined('capo-concorrente', 'department_head');
  const departmentId = await department('Corsa capo');
  let nomination: Promise<Awaited<ReturnType<typeof assign>>> | undefined;
  let result: Awaited<ReturnType<typeof assign>> | undefined;
  await sql.begin(async tx => {
    await tx`update public.memberships set role = 'member' where company_id = ${companyId} and user_id = ${head.id}`;
    nomination = Promise.resolve(assign(departmentId, head.id, true));
    const pending = Promise.resolve(nomination).then(value => { result = value; });
    await Promise.race([pending, new Promise(resolve => setTimeout(resolve, 300))]);
  });
  if (!result && nomination) result = await nomination;
  expect(result?.error?.code).toBe('KM001');
  expect(await sql`select 1 from public.department_members d join public.memberships m using(company_id,user_id) where d.is_head and m.role = 'member'`).toHaveLength(0);
});
