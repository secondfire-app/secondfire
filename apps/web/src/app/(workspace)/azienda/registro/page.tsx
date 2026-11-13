import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {checked,companyData} from '@koala/db';
import {accessEventLabels,accessEntryText,accessListText,parseAccessEvent,removalCauseLabels,type AccessEvent,type AccessNames} from '@koala/core';
import {activeCompany} from '@/lib/session';
function formatDate(value:string|null){
  const date=value?new Date(value):null;
  return date&&!Number.isNaN(date.getTime())?date.toLocaleString('it-IT'):'data non disponibile';
}
function EventBody({event,names}:{event:AccessEvent;names:AccessNames}){
  const {details}=event;
  return <>
    <p>Da {event.actor_name}</p><p>{[details.person,details.department??details.name,details.document].filter(Boolean).join(', ')}</p>
    {details.reserved!==undefined&&<p>Reparto {details.reserved?'riservato':'non riservato'}</p>}
    {details.is_head!==undefined&&<p>Incarico: {details.is_head?'capo reparto':'membro del reparto'}</p>}
    {details.access&&<p>Accesso tolto: {accessEntryText(details.access,names)}{details.cause?`, perché ${removalCauseLabels[details.cause]??'modifica di sistema'}`:''}</p>}
    {event.event_type==='document_access_changed'&&<details><summary>Prima e dopo la modifica</summary><p>Prima: {accessListText(details.before,names)}</p><p>Dopo: {accessListText(details.after,names)}</p></details>}
  </>;
}
export default async function AccessRegistry({searchParams}:{searchParams:Promise<{pagina?:string}>}){
  const {client,active}=await activeCompany();
  if(!active||active.role!=='owner') notFound();
  const parsed=z.coerce.number().int().min(1).max(100000).safeParse((await searchParams).pagina??1);
  if(!parsed.success) notFound();
  const page=parsed.data;
  const options=await companyData(client,active.company_id);
  const names:AccessNames={departments:options.departments,people:options.people.map(p=>({id:p.user_id,name:p.profiles.display_name}))};
  const events=checked(await client.from('access_events').select('*').eq('company_id',active.company_id).order('occurred_at',{ascending:false}).order('id').range((page-1)*50,page*50));
  return <div className="stack"><header className="page-heading"><div><h1>Registro degli accessi</h1><p className="muted">Solo i titolari vedono questo registro. Gli eventi non si modificano e non si cancellano.</p></div><Link href="/azienda">Torna ad Azienda</Link></header>
    {!events.length&&<p>Nessuna modifica registrata.</p>}
    <ol className="stack">{events.slice(0,50).map(row=>{
      // Un evento che non si riesce a leggere non blocca la pagina: resta una riga semplice.
      const entry=parseAccessEvent(row);
      if(!entry.readable) return <li key={entry.id} className="panel stack-small"><p>Evento del {formatDate(entry.occurredAt)} non leggibile. Il registro originale resta conservato.</p></li>;
      const {event}=entry;
      return <li key={event.id} className="panel stack-small"><div className="row wrap"><h2>{accessEventLabels[event.event_type]??'Evento registrato'}</h2><time dateTime={event.occurred_at}>{formatDate(event.occurred_at)}</time></div>
        <EventBody event={event} names={names}/></li>;
    })}</ol>
    <nav aria-label="Pagine del registro" className="row">{page>1&&<Link href={`/azienda/registro?pagina=${page-1}`}>Pagina precedente</Link>}<span>Pagina {page}</span>{events.length>50&&<Link href={`/azienda/registro?pagina=${page+1}`}>Pagina successiva</Link>}</nav>
  </div>;
}
