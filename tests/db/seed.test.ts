import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { anonymous, checked, sql } from '../helpers';
// La password della semina non passa dalla riga di comando: resterebbe in `ps` e nella cronologia.
const PASSWORD_VARIABLE = 'KOALA_SEED_PASSWORD';
const created: { email: string }[] = [];
function seed(args: string[], extra: Record<string, string> = {}) {
  const environment = { ...process.env, ...extra };
  return spawnSync('pnpm', ['exec', 'tsx', 'scripts/seed.ts', ...args], { encoding: 'utf8', env: environment });
}
afterAll(async () => {
  for (const { email } of created) {
    const users = await sql`select id from auth.users where email = ${email}`;
    const ids = users.map(row => String(row.id));
    if (ids.length === 0) continue;
    await sql`delete from public.companies where company_id in (select company_id from public.memberships where user_id = any(${ids}::uuid[]))`;
    await sql`delete from auth.users where id = any(${ids}::uuid[])`;
  }
  await sql.end();
});

it('rifiuta --password e non ripete la password nei messaggi', () => {
  const secret = randomBytes(18).toString('base64url');
  const email = `semina-rifiutata-${randomUUID()}@example.test`;
  const result = seed(['--email', email, '--password', secret, '--not-koala', '--company', 'Semina Rifiutata']);
  expect(result.status).toBe(1);
  expect(`${result.stdout}${result.stderr}`).not.toContain(secret);
  expect(result.stderr).toContain('Semina non riuscita');
});
it(`legge la password da ${PASSWORD_VARIABLE} senza stamparla`, async () => {
  const secret = randomBytes(18).toString('base64url');
  const email = `semina-variabile-${randomUUID()}@example.test`;
  created.push({ email });
  const result = seed(['--email', email, '--not-koala', '--company', 'Semina Variabile'], { [PASSWORD_VARIABLE]: secret });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).not.toContain(secret);
  checked(await anonymous().auth.signInWithPassword({ email, password: secret }));
});
it('genera e stampa una sola volta la password quando manca', async () => {
  const email = `semina-generata-${randomUUID()}@example.test`;
  created.push({ email });
  const environment = { ...process.env };
  delete environment[PASSWORD_VARIABLE];
  const result = spawnSync('pnpm', ['exec', 'tsx', 'scripts/seed.ts', '--email', email, '--not-koala', '--company', 'Semina Generata'], { encoding: 'utf8', env: environment });
  expect(result.status, result.stderr).toBe(0);
  const printed = result.stdout.match(/Password \(mostrata solo ora\): (\S+)/)?.[1];
  expect(printed).toBeDefined();
  expect(result.stdout.split(printed!).length - 1).toBe(1);
  checked(await anonymous().auth.signInWithPassword({ email, password: printed! }));
});
