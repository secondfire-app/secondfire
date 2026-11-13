import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { admin, checked, cleanup, company, person, sql } from '../helpers';
let owner: Awaited<ReturnType<typeof person>>;
let manager: Awaited<ReturnType<typeof person>>;
let member: Awaited<ReturnType<typeof person>>;
let companyId: string;
const companyIds: string[] = [];
const userIds: string[] = [];
beforeAll(async () => {
  owner = await person('owner'); userIds.push(owner.id);
  manager = await person('admin'); userIds.push(manager.id);
  member = await person('member'); userIds.push(member.id);
  companyId = await company(owner.id, 'Ruoli Fantasia'); companyIds.push(companyId);
  checked(await admin.from('memberships').insert([{ company_id: companyId, user_id: manager.id, role: 'admin' }, { company_id: companyId, user_id: member.id, role: 'member' }]).select());
});
afterAll(async () => { await cleanup(companyIds, userIds); await sql.end(); });
it('member non invita', async () => expect((await member.client.from('invitations').insert({ company_id: companyId, invited_by: member.id, email: 'nuovo@example.test', role: 'member' })).error?.code).toBe('42501'));
it('member non crea reparti', async () => expect((await member.client.from('departments').insert({ company_id: companyId, name: 'Abusivo' })).error?.code).toBe('42501'));
it('member non cambia il proprio ruolo', async () => {
  const result = await member.client.from('memberships').update({ role: 'owner' }).eq('company_id', companyId).eq('user_id', member.id).select();
  expect(result.data).toEqual([]);
  expect(checked(await admin.from('memberships').select('role').eq('company_id', companyId).eq('user_id', member.id).single()).role).toBe('member');
});
it.each(['update', 'delete'] as const)('admin non rimuove owner con %s', async operation => {
  const query = manager.client.from('memberships');
  const result = await (operation === 'update' ? query.update({ role: 'member' }) : query.delete()).eq('company_id', companyId).eq('user_id', owner.id);
  expect(result.error?.code).toBe('42501');
});
it.each(['update', 'delete'] as const)('ultimo owner protetto da %s', async operation => {
  const query = owner.client.from('memberships');
  const result = await (operation === 'update' ? query.update({ role: 'member' }) : query.delete()).eq('company_id', companyId).eq('user_id', owner.id);
  expect(result.error?.code).toBe('P0001');
});
it('owner assegna ruolo, admin crea e rinomina, reparto pieno non eliminabile', async () => {
  checked(await owner.client.from('memberships').update({ role: 'department_head' }).eq('company_id', companyId).eq('user_id', member.id).select());
  const department = checked(await manager.client.from('departments').insert({ company_id: companyId, name: 'Operazioni' }).select().single());
  checked(await manager.client.from('departments').update({ name: 'Vendite' }).eq('id', department.id).select());
  checked(await manager.client.from('department_members').insert({ company_id: companyId, department_id: department.id, user_id: member.id, is_head: true }).select());
  expect((await manager.client.from('departments').delete().eq('id', department.id)).error?.code).toBe('23503');
  checked(await manager.client.from('department_members').delete().eq('department_id', department.id).select());
  checked(await manager.client.from('departments').delete().eq('id', department.id).select());
});
it('non collega persone o reparti di altre aziende', async () => {
  const foreign = await person('esterno'); userIds.push(foreign.id);
  const department = checked(await manager.client.from('departments').insert({ company_id: companyId, name: 'Interno' }).select().single());
  expect((await manager.client.from('department_members').insert({ company_id: companyId, department_id: department.id, user_id: foreign.id })).error?.code).toBe('23503');
});
it('accettazione riservata all’email invitata, atomica e non ripetibile', async () => {
  const invited = await person('invitato'); userIds.push(invited.id);
  const invitation = checked(await owner.client.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: invited.email, role: 'member' }).select().single());
  expect((await manager.client.rpc('accept_invitation', { invitation_id: invitation.id })).error).not.toBeNull();
  checked(await invited.client.rpc('accept_invitation', { invitation_id: invitation.id }));
  expect(checked(await invited.client.from('companies').select('company_id'))).toContainEqual({ company_id: companyId });
  expect((await invited.client.rpc('accept_invitation', { invitation_id: invitation.id })).error).not.toBeNull();
});
it('rifiuta invito scaduto e invito inesistente', async () => {
  const invited = await person('scaduto'); userIds.push(invited.id);
  const invitation = checked(await admin.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: invited.email, role: 'member', expires_at: '2020-01-01T00:00:00Z' }).select().single());
  expect((await invited.client.rpc('accept_invitation', { invitation_id: invitation.id })).error).not.toBeNull();
  expect((await invited.client.rpc('accept_invitation', { invitation_id: randomUUID() })).error).not.toBeNull();
});
it('due rimozioni concorrenti non eliminano tutti i titolari', async () => {
  checked(await owner.client.from('memberships').update({ role: 'owner' }).eq('company_id', companyId).eq('user_id', manager.id).select());
  const results = await Promise.all([owner, manager].map(user => user.client.from('memberships').update({ role: 'admin' }).eq('company_id', companyId).eq('user_id', user.id)));
  expect(results.filter(result => result.error === null)).toHaveLength(1);
  expect(checked(await admin.from('memberships').select('user_id').eq('company_id', companyId).eq('role', 'owner'))).toHaveLength(1);
});
it('member non cancella appartenenze, assegnazioni o inviti altrui', async () => {
  const department = checked(await owner.client.from('departments').insert({ company_id: companyId, name: 'Protetto dai membri' }).select().single());
  checked(await owner.client.from('department_members').insert({ company_id: companyId, department_id: department.id, user_id: manager.id }).select());
  const invitation = checked(await owner.client.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: `protetto-${randomUUID()}@example.test`, role: 'member' }).select().single());
  const attempts = [
    member.client.from('memberships').delete().eq('company_id', companyId).eq('user_id', manager.id).select(),
    member.client.from('department_members').delete().eq('department_id', department.id).eq('user_id', manager.id).select(),
    member.client.from('invitations').delete().eq('id', invitation.id).select(),
  ];
  for (const result of await Promise.all(attempts)) expect(result.data ?? []).toEqual([]);
  expect(checked(await admin.from('memberships').select('user_id').eq('company_id', companyId).eq('user_id', manager.id))).toHaveLength(1);
  expect(checked(await admin.from('department_members').select('user_id').eq('department_id', department.id))).toHaveLength(1);
  expect(checked(await admin.from('invitations').select('id').eq('id', invitation.id))).toHaveLength(1);
});
it('member non cambia il ruolo di un’altra persona', async () => {
  const result = await member.client.from('memberships').update({ role: 'member' }).eq('company_id', companyId).eq('user_id', manager.id).select();
  expect(result.data ?? []).toEqual([]);
  expect(checked(await admin.from('memberships').select('role').eq('company_id', companyId).eq('user_id', manager.id).single()).role).not.toBe('member');
});
it('un invito non cambia il ruolo di chi è già membro', async () => {
  const present = await person('gia-presente'); userIds.push(present.id);
  checked(await admin.from('memberships').insert({ company_id: companyId, user_id: present.id, role: 'member' }).select());
  const invitation = checked(await owner.client.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: present.email, role: 'admin' }).select().single());
  checked(await present.client.rpc('accept_invitation', { invitation_id: invitation.id }));
  expect(checked(await admin.from('memberships').select('role').eq('company_id', companyId).eq('user_id', present.id).single()).role).toBe('member');
});

it('due cancellazioni concorrenti lasciano un titolare', async () => {
  const first = await person('owner-delete-a'); userIds.push(first.id);
  const second = await person('owner-delete-b'); userIds.push(second.id);
  const isolated = await company(first.id, 'Titolari concorrenti'); companyIds.push(isolated);
  checked(await admin.from('memberships').insert({company_id: isolated, user_id: second.id, role: 'owner'}).select());
  const results = await Promise.all([first, second].map(user => user.client.from('memberships').delete().eq('company_id', isolated).eq('user_id', user.id)));
  expect(results.filter(result => !result.error)).toHaveLength(1);
  expect(await sql`select user_id from public.memberships where company_id = ${isolated} and role = 'owner'`).toHaveLength(1);
});
