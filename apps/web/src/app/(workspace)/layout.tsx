import type { ReactNode } from 'react';
import Link from 'next/link';
import { ActionForm } from '@/components/action-form';
import { Button } from '@/components/ui/button';
import { activeCompany } from '@/lib/session';
import { logout } from '../accesso/actions';
import { switchCompany } from './azienda/actions';
const navigation = [['chat', 'Chat'], ['stanze', 'Stanze'], ['agenti', 'Agenti'], ['documenti', 'Documenti'], ['prove', 'Prove'], ['tracce', 'Tracce'], ['azienda', 'Azienda']] as const;
export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { user, companies, active } = await activeCompany();
  return <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
    <aside className="border-b border-stone-200 bg-white p-5 md:border-r md:border-b-0">
      <Link href="/azienda" className="text-xl font-semibold text-green-800">Koala Manager</Link>
      <p className="mt-2 break-all text-xs text-stone-600">{user.email}</p>
      {companies.length > 1 && <ActionForm action={switchCompany} submit="Cambia azienda" className="mt-6">
        <label htmlFor="active-company">Azienda attiva</label>
        <select key={active?.company_id} id="active-company" name="companyId" defaultValue={active?.company_id}>{companies.map(company => <option key={company.company_id} value={company.company_id}>{company.companies.name}</option>)}</select>
      </ActionForm>}
      <nav aria-label="Navigazione principale" className="my-6 grid grid-cols-2 gap-1 md:grid-cols-1">{navigation.map(([path, label]) => <Link className="rounded-md px-3 py-2 text-sm hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-green-700" key={path} href={`/${path}`}>{label}</Link>)}</nav>
      <form action={logout}><Button variant="outline" type="submit">Esci</Button></form>
    </aside>
    <main className="min-w-0 p-5 md:p-10">{children}</main>
  </div>;
}
