import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { admin, checked, cleanup, company, person, sql } from '../helpers';
// Le date dell'invito sono decise dal database; l'invito segue la vita di chi lo ha creato.
type Person = Awaited<ReturnType<typeof person>>;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 14;
let owner: Person;
let companyId: string;
const companyIds: string[] = [];
const userIds: string[] = [];
const email = () => `invito-${randomUUID()}@example.test`;
beforeAll(async () => {
  owner = await person('titolare-inviti'); userIds.push(owner.id);
  companyId = await company(owner.id, 'Inviti Fantasia'); companyIds.push(companyId);
});
afterAll(async () => { await cleanup(companyIds, userIds); await sql.end(); });

it.each([
  ['expires_at', new Date(Date.now() + 365 * DAY_MS).toISOString()],
  ['created_at', new Date(Date.now() + 365 * DAY_MS).toISOString()],
])('il client non sceglie %s', async (column, value) => {
  const result = await owner.client.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: email(), role: 'member', [column]: value });
  expect(result.error?.code).toBe('42501');
});
it('la scadenza predefinita resta entro 14 giorni', async () => {
  const invitation = checked(await owner.client.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: email(), role: 'member' }).select().single());
  const lifetime = Date.parse(invitation.expires_at) - Date.parse(invitation.created_at);
  expect(lifetime).toBeGreaterThan(0);
  expect(lifetime).toBeLessThanOrEqual(MAX_DAYS * DAY_MS);
});
it('nemmeno la chiave di servizio crea un invito che dura più di 14 giorni', async () => {
  const expiresAt = new Date(Date.now() + (MAX_DAYS + 1) * DAY_MS).toISOString();
  const result = await admin.from('invitations').insert({ company_id: companyId, invited_by: owner.id, email: email(), role: 'member', expires_at: expiresAt });
  expect(result.error?.code).toBe('23514');
});
it('cancellare chi ha invitato cancella i suoi inviti', async () => {
  const inviter = await person('amministratore-cancellato'); userIds.push(inviter.id);
  checked(await admin.from('memberships').insert({ company_id: companyId, user_id: inviter.id, role: 'admin' }).select());
  const invitation = checked(await inviter.client.from('invitations').insert({ company_id: companyId, invited_by: inviter.id, email: email(), role: 'member' }).select().single());
  checked(await admin.auth.admin.deleteUser(inviter.id));
  userIds.splice(userIds.indexOf(inviter.id), 1);
  expect(checked(await admin.from('invitations').select('id').eq('id', invitation.id))).toEqual([]);
});
