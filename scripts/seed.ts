import { randomBytes, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';
import { z } from 'zod';
import { emailSchema, nameSchema, passwordSchema } from '../packages/core/src/index';

const env = z.object({ NEXT_PUBLIC_SUPABASE_URL: z.url(), SUPABASE_SERVICE_ROLE_KEY: z.string().min(1), DATABASE_URL: z.string().min(1) }).parse(process.env);
const sql = postgres(env.DATABASE_URL, { max: 1 });
const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
let createdUserId: string | undefined;
try {
  const { values } = parseArgs({ options: { email: { type: 'string' }, password: { type: 'string' }, company: { type: 'string' }, 'not-koala': { type: 'boolean', default: false } }, strict: true });
  const email = emailSchema.parse(values.email ?? `titolare-${randomUUID().slice(0, 8)}@example.test`);
  const password = passwordSchema.parse(values.password ?? randomBytes(24).toString('base64url'));
  const name = nameSchema.parse(values.company ?? 'Koala Fantasia');
  const result = await client.auth.admin.createUser({ email, password, email_confirm: true });
  if (result.error || !result.data.user) throw new Error('Creazione utente non riuscita: verifica che l’email non esista già.');
  createdUserId = result.data.user.id;
  const companyId = randomUUID();
  await sql.begin(async transaction => {
    await transaction`insert into public.companies(company_id, name, is_koala) values (${companyId}, ${name}, ${!values['not-koala']})`;
    await transaction`insert into public.memberships(company_id, user_id, role) values (${companyId}, ${createdUserId!}, 'owner')`;
  });
  createdUserId = undefined;
  console.log(`Azienda creata: ${name}\nEmail: ${email}\nPassword (mostrata solo ora): ${password}\nAccesso: http://127.0.0.1:3000/accesso`);
} catch {
  if (createdUserId) {
    const cleanup = await client.auth.admin.deleteUser(createdUserId);
    if (cleanup.error) console.error('Pulizia non riuscita: controlla l’utente appena creato prima di ripetere la semina.');
  }
  console.error('Semina non riuscita. Verifica gli argomenti, le migrazioni, l’unicità dell’email e dell’azienda Koala.');
  process.exitCode = 1;
} finally {
  await sql.end();
}
