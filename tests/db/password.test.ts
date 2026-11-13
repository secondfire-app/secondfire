import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { admin, anonymous, checked, cleanup, person, sql } from '../helpers';
// Solo una persona nuova, arrivata con un invito, sceglie la prima password.
const userIds: string[] = [];
afterAll(async () => { await cleanup([], userIds); await sql.end(); });
async function invitedNewcomer() {
  const email = `nuovo-${randomUUID()}@example.test`;
  const link = checked(await admin.auth.admin.generateLink({ type: 'invite', email }));
  if (!link.user) throw new Error('Utente invitato non creato');
  userIds.push(link.user.id);
  const client = anonymous();
  checked(await client.auth.verifyOtp({ type: 'invite', token_hash: link.properties.hashed_token }));
  return client;
}
it('chi ha già un account non deve scegliere una password', async () => {
  const existing = await person('account-esistente'); userIds.push(existing.id);
  expect(checked(await existing.client.rpc('needs_password'))).toBe(false);
});
it('la persona invitata deve sceglierla finché non la salva', async () => {
  const client = await invitedNewcomer();
  expect(checked(await client.rpc('needs_password'))).toBe(true);
  expect((await client.rpc('first_password_saved')).error).toBeNull();
  expect(checked(await client.rpc('needs_password'))).toBe(false);
});
it('anon non interroga lo stato della password', async () => {
  expect((await anonymous().rpc('needs_password')).error?.code).toBe('42501');
});
