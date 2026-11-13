import { randomBytes, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';
import { z } from 'zod';
import { emailSchema, nameSchema, passwordSchema } from '../packages/core/src/index';

// La password arriva da una variabile d'ambiente o viene generata: mai dalla riga di comando.
const PASSWORD_VARIABLE = 'KOALA_SEED_PASSWORD';
const env = z.object({ NEXT_PUBLIC_SUPABASE_URL: z.url(), SUPABASE_SERVICE_ROLE_KEY: z.string().min(1), DATABASE_URL: z.string().min(1), [PASSWORD_VARIABLE]: z.string().optional() }).parse(process.env);
const sql = postgres(env.DATABASE_URL, { max: 1 });
const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
let createdUserId: string | undefined;
try {
  const { values } = parseArgs({ options: { email: { type: 'string' }, company: { type: 'string' }, 'not-koala': { type: 'boolean', default: false } }, strict: true });
  const email = emailSchema.parse(values.email ?? `titolare-${randomUUID().slice(0, 8)}@example.test`);
  const chosen = env[PASSWORD_VARIABLE];
  const password = passwordSchema.parse(chosen ?? randomBytes(24).toString('base64url'));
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
  const passwordLine = chosen ? `Password: quella indicata in ${PASSWORD_VARIABLE}` : `Password (mostrata solo ora): ${password}`;
  console.log(`Azienda creata: ${name}\nEmail: ${email}\n${passwordLine}\nAccesso: http://127.0.0.1:3000/accesso`);
} catch (error) {
  console.error('Dettaglio:', safeMessage(error));
  if (createdUserId) {
    const cleanup = await client.auth.admin.deleteUser(createdUserId);
    if (cleanup.error) console.error('Pulizia non riuscita: controlla l’utente appena creato prima di ripetere la semina.');
  }
  console.error('Semina non riuscita. Verifica gli argomenti, le migrazioni, l’unicità dell’email e dell’azienda Koala.');
  process.exitCode = 1;
} finally {
  await sql.end();
}
// Riporta il motivo senza valori: gli errori di Zod citano solo i campi, gli altri solo il messaggio.
function safeMessage(error: unknown): string {
  if (error instanceof z.ZodError) return `dati non validi (${error.issues.map(issue => issue.path.join('.') || 'valore').join(', ')})`;
  return error instanceof Error ? error.message : 'errore sconosciuto';
}
