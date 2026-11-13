import Link from 'next/link';
import { canManageCompany, grantableRoles, roleLabels } from '@koala/core';
import { companyData } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { activeCompany } from '@/lib/session';
import { invite, revokeInvitation } from './actions';
import { Departments } from './departments';
import {CompanyBudget} from './budget';
import { People } from './people';
export default async function CompanyPage() {
  const {client, active, user} = await activeCompany();
  if (!active) return <section className="panel empty stack-small"><h1>Nessuna azienda disponibile</h1><p>Apri il collegamento ricevuto via email per accettare il tuo invito.</p></section>;
  const data = await companyData(client, active.company_id);
  const editable = canManageCompany(active.role);
  return <div className="company-columns">
    <div className="stack"><header className="page-heading"><div><h1>Persone e reparti</h1><p className="muted">{data.people.length} persone, {data.departments.length} reparti. Ognuno entra con il proprio account.</p></div></header>
      {active.role === 'owner' && <Link href="/azienda/registro">Registro degli accessi</Link>}
      {active.role==='owner'&&<CompanyBudget client={client} companyId={active.company_id}/>}
      <People data={data} companyId={active.company_id} actorRole={active.role} actorId={user.id}/>
      <Departments data={data} companyId={active.company_id} editable={editable} actorId={user.id} actorRole={active.role}/>
    </div>
    {editable && <aside className="panel panel-tinted stack" aria-labelledby="invite-title">
      <header className="stack-small"><h2 id="invite-title">Invita una persona</h2><p className="small muted">Riceve un’email ed entra con il proprio account.</p></header>
      <ActionForm action={invite} submit="Invia invito" className="divider">
        <input type="hidden" name="companyId" value={active.company_id}/>
        <label htmlFor="invite-email">Email del collega</label><Input id="invite-email" name="email" type="email" placeholder="nome@azienda.it" maxLength={254} required />
        <label htmlFor="invite-role">Ruolo iniziale</label><select id="invite-role" name="role" defaultValue="member">{grantableRoles(active.role).map(role => <option key={role} value={role}>{roleLabels[role]}</option>)}</select>
        <p className="notice small">Il ruolo gestisce persone e reparti. Il permesso di gestire gli agenti si concede a parte.</p>
      </ActionForm>
      <section className="divider stack-small"><h3 className="eyebrow">Inviti in attesa</h3>
        {data.invitations.length === 0 && <p className="small muted">Nessun invito in attesa.</p>}
        {data.invitations.map(invitation => <div key={invitation.id} className="stack-small">
          <p className="break"><strong>{invitation.email}</strong></p><p className="small muted">{roleLabels[invitation.role]}, scade il {new Date(invitation.expires_at).toLocaleDateString('it-IT')}</p>
          <ActionForm action={revokeInvitation} submit="Revoca invito"><input type="hidden" name="companyId" value={active.company_id}/><input type="hidden" name="invitationId" value={invitation.id}/></ActionForm>
        </div>)}
      </section>
    </aside>}
  </div>;
}
