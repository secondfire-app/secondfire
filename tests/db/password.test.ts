import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { admin, anonymous, checked, cleanup, company, person, sql } from '../helpers';
// Solo una persona nuova, arrivata con un invito accettato, sceglie la prima password.
const userIds: string[] = [];
const companyIds: string[] = [];
afterAll(async () => { await cleanup(companyIds, userIds); await sql.end(); });
async function invitation(confirmed = false) {
  const owner = await person('owner-password'); userIds.push(owner.id);
  const companyId = await company(owner.id, 'Password Fantasia'); companyIds.push(companyId);
  const email = `nuovo-${randomUUID()}@example.test`;
  const link = checked(await admin.auth.admin.generateLink({ type: 'invite', email }));
  if (!link.user || !link.properties) throw new Error('Invito di prova non creato');
  userIds.push(link.user.id);
  const invite = checked(await owner.client.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email, role: 'member' }).select().single());
  const client = anonymous();
  if (confirmed) checked(await client.auth.verifyOtp({ type: 'invite', token_hash: link.properties.hashed_token }));
  return { client, userId: link.user.id, owner, companyId, invite };
}
it('chi ha già un account non deve scegliere una password', async () => {
  const existing = await person('account-esistente'); userIds.push(existing.id);
  expect(checked(await existing.client.rpc('needs_password'))).toBe(false);
});
it('senza appartenenza la prima password viene rifiutata anche da Auth', async () => {
  const { client } = await invitation(true);
  expect((await client.auth.updateUser({ password: randomBytes(24).toString('base64url') })).error).not.toBeNull();
});
it('revocare l’ultimo invito elimina l’utente mai confermato e il segnaposto', async () => {
  const { owner, invite, userId } = await invitation();
  checked(await owner.client.from('invitations').delete().eq('id', invite.id).select());
  expect(await sql`select id from auth.users where id = ${userId}`).toHaveLength(0);
  expect(await sql`select user_id from private.pending_passwords where user_id = ${userId}`).toHaveLength(0);
});
it('la password salvata cancella il segnaposto senza una seconda chiamata', async () => {
  const { client, invite, userId, owner, companyId } = await invitation(true);
  checked(await client.rpc('accept_invitation', { invitation_id: invite.id }));
  expect(checked(await client.rpc('needs_password'))).toBe(true);
  checked(await client.auth.updateUser({ password: randomBytes(24).toString('base64url') }));
  expect(await sql`select user_id from private.pending_passwords where user_id = ${userId}`).toHaveLength(0);
  expect(checked(await client.rpc('needs_password'))).toBe(false);
  const next = checked(await owner.client.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: invite.email, role: 'member' }).select().single());
  checked(await client.rpc('accept_invitation', { invitation_id: next.id }));
  expect(checked(await client.rpc('needs_password'))).toBe(false);
});
it('un nuovo invito a un account confermato non crea il segnaposto', async () => {
  const existing = await person('confermato'); userIds.push(existing.id);
  await admin.auth.admin.inviteUserByEmail(existing.email);
  expect(await sql`select user_id from private.pending_passwords where user_id = ${existing.id}`).toHaveLength(0);
});
it('un altro invito pendente conserva l’utente non confermato', async () => {
  const { owner, invite, userId } = await invitation();
  const otherCompany = await company(owner.id, 'Secondo invito Fantasia'); companyIds.push(otherCompany);
  checked(await owner.client.from('invitations').insert({ company_id: otherCompany, invited_by: owner.id, email: invite.email, role: 'member' }).select());
  checked(await owner.client.from('invitations').delete().eq('id', invite.id).select());
  expect(await sql`select id from auth.users where id = ${userId}`).toHaveLength(1);
});
it('anon non interroga lo stato della password', async () => {
  expect((await anonymous().rpc('needs_password')).error?.code).toBe('42501');
});
it('revocare conserva un utente non confermato che ha un’appartenenza', async () => {
  const {owner, invite, userId, companyId} = await invitation();
  checked(await admin.from('memberships').insert({company_id: companyId, user_id: userId, role: 'member'}).select());
  checked(await owner.client.from('invitations').delete().eq('id', invite.id).select());
  expect(await sql`select id from auth.users where id = ${userId}`).toHaveLength(1);
});
