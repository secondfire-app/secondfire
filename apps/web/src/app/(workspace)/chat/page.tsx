import Link from 'next/link';
import {z} from 'zod';
import {listConversations,listPublishedAgents} from '@koala/db';
import {activeCompany} from '@/lib/session';
import {Composer} from '@/components/conversations/composer';
import {RecentConversations} from '@/components/conversations/recent';
export default async function ChatHome({searchParams}:{searchParams:Promise<{agente?:string}>}){
 const {client,active}=await activeCompany();if(!active)return <p>Nessuna azienda disponibile.</p>;
 const [conversations,agents,params]=await Promise.all([listConversations(client,active.company_id),listPublishedAgents(client,active.company_id),searchParams]);
 const parsed=z.uuid().safeParse(params.agente);const initialAgent=parsed.success&&agents.some(agent=>agent.id===parsed.data)?parsed.data:'';
 return <div className="stack"><header className="page-heading"><div><h1>Da dove cominciamo?</h1><p className="muted">Scrivi a un agente o apri una stanza con i colleghi.</p></div></header>
  <Composer companyId={active.company_id} agents={agents} initialAgent={initialAgent}/>
  <div className="chat-home-columns">{(['room','personal'] as const).map(kind=><section className="stack-small" key={kind}><div className="row"><h2>{kind==='room'?'Stanze':'Chat personali'}</h2>{kind==='room'&&<Link href="/stanze">Nuova stanza</Link>}</div>
   {conversations.some(c=>c.kind===kind)?<RecentConversations items={conversations.filter(c=>c.kind===kind)}/>:<p className="muted">{kind==='room'?'Non partecipi ancora a una stanza.':'La tua prima chat comincia dal campo qui sopra.'}</p>}
  </section>)}</div>
 </div>;
}
