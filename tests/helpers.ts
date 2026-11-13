import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';
import { z } from 'zod';

const env = z.object({ NEXT_PUBLIC_SUPABASE_URL: z.url(), NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1), SUPABASE_SERVICE_ROLE_KEY: z.string().min(1), DATABASE_URL: z.string().min(1), MAILPIT_URL: z.url() }).parse(process.env);
export const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
export const sql = postgres(env.DATABASE_URL, { max: 4 });
export const mailUrl = env.MAILPIT_URL;
export const anonymous = () => createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
export function checked<T extends { data: unknown; error: unknown }>(result: T): NonNullable<T['data']> {
  if (result.error) throw result.error;
  if (result.data === null || result.data === undefined) throw new Error('Risposta incompleta');
  return result.data as NonNullable<T['data']>;
}
export async function person(label: string) {
  const email = `${label}-${randomUUID()}@example.test`;
  const password = randomBytes(24).toString('base64url');
  const { user } = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  if (!user) throw new Error('Utente di prova non creato');
  const client = anonymous();
  checked(await client.auth.signInWithPassword({ email, password }));
  return { id: user.id, email, password, client };
}
export async function company(ownerId: string, name: string) {
  const companyId = randomUUID();
  await sql.begin(async tx => {
    await tx`insert into public.companies(company_id, name) values (${companyId}, ${name})`;
    await tx`insert into public.memberships(company_id, user_id, role) values (${companyId}, ${ownerId}, 'owner')`;
  });
  return companyId;
}
// Cancella soltanto le fixture create dalla suite; mai un reset globale.
export async function cleanup(companyIds: string[], userIds: string[]) {
  // Elimina tramite Storage API soltanto gli oggetti delle aziende di prova.
  const [storage] = await sql`select to_regclass('public.document_versions') as present`;
  if (storage?.present && companyIds.length) {
    const files = await sql`select storage_path from public.document_versions where company_id in ${sql(companyIds)}`;
    if (files.length) checked(await admin.storage.from('documents').remove(files.map(row => row.storage_path)));
  }
  // Solo il proprietario del database locale può disabilitare la protezione,
  // nella transazione di pulizia delle fixture. Nessuna API applicativa lo può fare.
  if (companyIds.length) await sql.begin(async tx => {
    const [table] = await tx`select to_regclass('public.agent_versions') as present`;
    if (table?.present) await tx`alter table public.agent_versions disable trigger guard_agent_version`;
    const [links] = await tx`select to_regclass('public.agent_version_documents') as present`;
    if (links?.present) await tx`alter table public.agent_version_documents disable trigger guard_agent_document`;
    const [audit] = await tx`select to_regclass('public.access_events') as present`;
    if (audit?.present) await tx`alter table public.access_events disable trigger guard_access_event`;
    for (const id of companyIds) await tx`delete from public.companies where company_id = ${id}`;
    if (audit?.present) await tx`alter table public.access_events enable trigger guard_access_event`;
    if (table?.present) await tx`alter table public.agent_versions enable trigger guard_agent_version`;
    if (links?.present) await tx`alter table public.agent_version_documents enable trigger guard_agent_document`;
  });
  for (const id of userIds) {
    if ((await sql`select id from auth.users where id = ${id}`).length) checked(await admin.auth.admin.deleteUser(id));
  }
}
