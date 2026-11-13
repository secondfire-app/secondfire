import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { canManageAgents } from '@koala/core';
import { listAgents, agentWorkshop } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { activeCompany } from '@/lib/session';
import { addAgent } from './actions';
import { AgentDetail } from './detail';
export default async function AgentsPage({searchParams}: {searchParams: Promise<{id?: string; nuovo?: string}>}) {
  const {client, active} = await activeCompany();
  if (!active || !canManageAgents(active.role, active.can_manage_agents)) notFound();
  const query = await searchParams;
  if (query.id && !z.uuid().safeParse(query.id).success) notFound();
  const agents = await listAgents(client, active.company_id);
  const selected = query.id ? agents.find(agent => agent.id === query.id) : agents[0];
  if (query.id && !selected) notFound();
  const workshop = selected ? await agentWorkshop(client, {companyId: active.company_id, agentId: selected.id}) : {versions: [], origin: 'custom', restorations: [], fingerprint: ''};
  return <><header className="page-heading"><div><h1>Agenti</h1><p className="muted">Qui si creano e si pubblicano i dipendenti virtuali.</p></div><Link className="button button-outline" href="/agenti?nuovo=1">+ Nuovo agente</Link></header>
    <div className="workshop"><section className="agent-list" aria-label="Elenco agenti">
      {agents.map(agent => <Link className="panel" href={`/agenti?id=${agent.id}`} key={agent.id} aria-current={selected?.id === agent.id && !query.nuovo ? 'page' : undefined}><span className="avatar" aria-hidden="true">{agent.name.slice(0,1)}</span><div className="break"><strong>{agent.name}</strong><p className="small muted">{agent.role}</p></div></Link>)}
      {agents.length === 0 && <p className="muted">Non ci sono ancora agenti. Crea il primo con un nome e un ruolo.</p>}
    </section>
    {query.nuovo || !selected ? <section className="panel stack"><h2>Nuovo agente</h2><p className="muted">Nome e ruolo bastano per iniziare. Potrai preparare le istruzioni nella bozza.</p>
      <ActionForm action={addAgent} submit="Crea agente"><input type="hidden" name="companyId" value={active.company_id}/>
        <label htmlFor="agent-name">Nome</label><Input id="agent-name" name="name" maxLength={100} required/>
        <label htmlFor="agent-role">Ruolo in una riga</label><Input id="agent-role" name="role" maxLength={160} required/>
        <label htmlFor="agent-description">Descrizione breve (facoltativa)</label><Input id="agent-description" name="description" maxLength={1000}/>
      </ActionForm></section> : <AgentDetail key={selected.id} agent={selected} client={client} {...workshop}/>}
    </div></>;
}
