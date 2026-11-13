import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { listCompanies } from '@koala/db';
import { serverClient } from './supabase';
export const COMPANY_COOKIE = 'koala_company';
export async function requireUser(writable = false, missingDestination = '/accesso') {
  const client = await serverClient(writable);
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) redirect(missingDestination);
  return { client, user: data.user };
}
export async function activeCompany() {
  const { client, user } = await requireUser();
  const companies = await listCompanies(client, user.id);
  const requested = (await cookies()).get(COMPANY_COOKIE)?.value;
  const active = companies.find(company => company.company_id === requested) ?? companies[0];
  return { client, user, companies, active };
}
