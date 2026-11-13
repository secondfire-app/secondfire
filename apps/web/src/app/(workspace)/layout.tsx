import Link from 'next/link';
import type { ReactNode } from 'react';
import { canManageAgents, roleLabels } from '@koala/core';
import { checked, listPublishedAgents, listConversations } from '@koala/db';
import {ConversationUpdates} from '@/components/conversations/realtime';
import {RecentConversations} from '@/components/conversations/recent';
import { Brand } from '@/components/brand';
import { Navigation, Breadcrumb } from '@/components/navigation';
import { ActionForm } from '@/components/action-form';
import { Button } from '@/components/ui/button';
import { activeCompany } from '@/lib/session';
import { logout } from '../accesso/actions';
import { switchCompany } from './azienda/actions';
export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { client, user, companies, active } = await activeCompany();
  const profile = checked(await client.from('profiles').select('display_name').eq('id', user.id).single());
  const manageAgents = Boolean(active && canManageAgents(active.role, active.can_manage_agents));
  const agents = active ? await listPublishedAgents(client, active.company_id) : [];
  const recent = active ? await listConversations(client,active.company_id) : [];
  return <div className="workspace">
    <aside className="sidebar">
      <Brand />
      <div className="stack-small"><Link className="button button-outline" href="/chat">+ Nuova chat</Link><Navigation manageAgents={manageAgents} /></div>
      <section className="sidebar-section"><h2 className="eyebrow">La tua squadra virtuale</h2>
        <ul className="team-list">{agents.map(agent => <li key={agent.id}><span className="avatar" aria-hidden="true">{agent.name.slice(0,1)}</span><div className="break"><Link href={`/chat?agente=${agent.id}`}><strong>{agent.name}</strong></Link><p className="small muted">{agent.role}</p></div></li>)}</ul>
        {agents.length === 0 && <p className="small muted">Nessun agente disponibile.</p>}
      </section>
      <section className="sidebar-section"><h2 className="eyebrow">Stanze e chat recenti</h2><RecentConversations compact items={recent.slice(0,8)}/></section>
      <section className="sidebar-section company-switcher stack-small">
        <h2>{active?.companies.name ?? 'Nessuna azienda'}</h2>
        <p className="small muted break">{profile.display_name}{active ? `, ${roleLabels[active.role].toLowerCase()}` : ''}</p>
        {companies.length > 1 && <ActionForm action={switchCompany} submit="Cambia azienda">
          <label htmlFor="active-company">Azienda attiva</label><select key={active?.company_id} id="active-company" name="companyId" defaultValue={active?.company_id}>{companies.map(company => <option key={company.company_id} value={company.company_id}>{company.companies.name}</option>)}</select>
        </ActionForm>}
        <form action={logout}><Button variant="ghost" type="submit">Esci</Button></form>
      </section>
    </aside>
    <div className="workspace-body"><Breadcrumb company={active?.companies.name ?? 'Koala Manager'} /><main className="workspace-main">{active&&<ConversationUpdates companyId={active.company_id} userId={user.id}/>} {children}</main></div>
  </div>;
}
