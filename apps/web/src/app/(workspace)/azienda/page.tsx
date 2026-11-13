import { canManageCompany, grantableRoles, roleLabels } from '@koala/core';
import { companyData } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { activeCompany } from '@/lib/session';
import { invite, revokeInvitation } from './actions';
import { Departments } from './departments';
import { People } from './people';
export default async function CompanyPage() {
  const { client, active } = await activeCompany();
  if (!active) return <><h1 className="text-2xl font-semibold">Nessuna azienda disponibile</h1><p className="mt-4">Apri il collegamento ricevuto via email per accettare il tuo invito.</p></>;
  const data = await companyData(client, active.company_id);
  const editable = canManageCompany(active.role);
  return <div className="mx-auto max-w-6xl space-y-8">
    <header><h1 className="text-sm font-medium text-stone-600">Azienda</h1><h2 className="mt-2 text-3xl font-semibold">{active.companies.name}</h2><p className="mt-2 text-sm text-stone-600">{roleLabels[active.role]}{active.companies.is_koala ? ' · Azienda Koala' : ''}</p></header>
    <div className="grid gap-8 xl:grid-cols-[1.3fr_1fr]">
      <div className="space-y-8"><People data={data} companyId={active.company_id} actorRole={active.role} />
        {editable && <section aria-labelledby="invite-title" className="space-y-4 rounded-lg border border-stone-200 bg-white p-4">
          <h2 id="invite-title" className="text-xl font-semibold">Invita una persona</h2>
          <ActionForm action={invite} submit="Invia invito">
            <input type="hidden" name="companyId" value={active.company_id} />
            <label htmlFor="invite-email">Email del collega</label><Input id="invite-email" name="email" type="email" maxLength={254} required />
            <label htmlFor="invite-role">Ruolo iniziale</label><select id="invite-role" name="role" defaultValue="member">{grantableRoles(active.role).map(role => <option key={role} value={role}>{roleLabels[role]}</option>)}</select>
          </ActionForm>
          {data.invitations.length > 0 && <div><h3 className="mb-2 font-medium">Inviti in attesa</h3><ul className="space-y-3">{data.invitations.map(invitation => <li key={invitation.id} className="border-t border-stone-100 pt-3">
            <p className="break-all text-sm">{invitation.email} · {roleLabels[invitation.role]}</p>
            <p className="mb-2 text-xs text-stone-600">Scadenza: {new Date(invitation.expires_at).toLocaleDateString('it-IT')}</p>
            <ActionForm action={revokeInvitation} submit="Revoca invito"><input type="hidden" name="companyId" value={active.company_id} /><input type="hidden" name="invitationId" value={invitation.id} /></ActionForm>
          </li>)}</ul></div>}
        </section>}
      </div>
      <Departments data={data} companyId={active.company_id} editable={editable} />
    </div>
  </div>;
}
