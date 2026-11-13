import { notFound } from 'next/navigation';
import { canManageAgents } from '@koala/core';
import { activeCompany } from '@/lib/session';
const titles: Record<string, string> = { chat: 'Chat', stanze: 'Stanze', documenti: 'Documenti', prove: 'Prove', tracce: 'Tracce' };
export default async function Placeholder({ params }: { params: Promise<{ section: string }> }) {
  const section = (await params).section;
  const title = titles[section];
  if (!title) notFound();
  if (['prove', 'tracce'].includes(section)) {
    const {active} = await activeCompany();
    if (!active || !canManageAgents(active.role, active.can_manage_agents)) notFound();
  }
  return <><header className="page-heading"><div><h1>{title}</h1><p className="muted">Il tuo spazio di lavoro in Koala Manager.</p></div></header><section className="panel empty stack-small"><h2>In arrivo</h2><p className="muted">Questa sezione sarà disponibile in un prossimo passo.</p></section></>;
}
