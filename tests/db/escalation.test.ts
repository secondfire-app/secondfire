import { afterAll, beforeAll, expect, it } from 'vitest';
import { admin, checked, cleanup, company, person, sql } from '../helpers';
// Solo un titolare concede il ruolo di titolare, sia cambiando un ruolo sia con un invito.
type Person = Awaited<ReturnType<typeof person>>;
let owner: Person;
let manager: Person;
let companyId: string;
const companyIds: string[] = [];
const userIds: string[] = [];
async function joined(label: string, role: 'owner' | 'admin' | 'member') {
  const user = await person(label); userIds.push(user.id);
  checked(await admin.from('memberships').insert({ company_id: companyId, user_id: user.id, role }).select());
  return user;
}
async function roleOf(userId: string) {
  const rows = checked(await admin.from('memberships').select('role').eq('company_id', companyId).eq('user_id', userId));
  return rows[0]?.role;
}
beforeAll(async () => {
  owner = await person('titolare-promozioni'); userIds.push(owner.id);
  companyId = await company(owner.id, 'Promozioni Fantasia'); companyIds.push(companyId);
  manager = await joined('amministratore-promozioni', 'admin');
});
afterAll(async () => { await cleanup(companyIds, userIds); await sql.end(); });

it('admin non si promuove titolare', async () => {
  const result = await manager.client.from('memberships').update({ role: 'owner' }).eq('company_id', companyId).eq('user_id', manager.id).select();
  expect(result.error?.code).toBe('42501');
  expect(await roleOf(manager.id)).toBe('admin');
});
it('admin non promuove un altro membro a titolare', async () => {
  const colleague = await joined('membro-promosso-da-admin', 'member');
  const result = await manager.client.from('memberships').update({ role: 'owner' }).eq('company_id', companyId).eq('user_id', colleague.id).select();
  expect(result.error?.code).toBe('42501');
  expect(await roleOf(colleague.id)).toBe('member');
});
it('titolare promuove un membro a titolare', async () => {
  const colleague = await joined('membro-promosso-da-titolare', 'member');
  checked(await owner.client.from('memberships').update({ role: 'owner' }).eq('company_id', companyId).eq('user_id', colleague.id).select());
  expect(await roleOf(colleague.id)).toBe('owner');
});
it('admin non invita come titolare', async () => {
  const result = await manager.client.from('invitations').insert({ company_id: companyId, invited_by: manager.id, email: 'titolare-abusivo@example.test', role: 'owner' });
  expect(result.error?.code).toBe('42501');
});
it('titolare invita come titolare e l’accettazione crea un titolare', async () => {
  const invited = await person('invitato-titolare'); userIds.push(invited.id);
  const invitation = checked(await owner.client.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: invited.email, role: 'owner' }).select().single());
  checked(await invited.client.rpc('accept_invitation', { invitation_id: invitation.id }));
  expect(await roleOf(invited.id)).toBe('owner');
});
it('invito da titolare poi retrocesso ad admin non crea un titolare', async () => {
  const inviter = await joined('titolare-retrocesso', 'owner');
  const invited = await person('invitato-da-retrocesso'); userIds.push(invited.id);
  const invitation = checked(await inviter.client.from('invitations').insert({ company_id: companyId, invited_by: inviter.id, email: invited.email, role: 'owner' }).select().single());
  checked(await owner.client.from('memberships').update({ role: 'admin' }).eq('company_id', companyId).eq('user_id', inviter.id).select());
  const result = await invited.client.rpc('accept_invitation', { invitation_id: invitation.id });
  expect(result.error?.code).toBe('42501');
  expect(await roleOf(invited.id)).toBeUndefined();
});
