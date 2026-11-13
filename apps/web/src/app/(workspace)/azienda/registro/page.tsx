import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {checked,companyData} from '@koala/db';
import {documentAccessSchema} from '@koala/core';
import {activeCompany} from '@/lib/session';
const eventLabels:Record<string,string>={
  department_member_added:'Persona aggiunta al reparto',department_member_changed:'Incarico nel reparto modificato',department_member_removed:'Persona rimossa dal reparto',
  department_reservation_changed:'Riservatezza del reparto modificata',document_access_changed:'Accesso al documento modificato',
  agent_permission_granted:'Permesso di gestire gli agenti concesso',agent_permission_revoked:'Permesso di gestire gli agenti revocato',
};
const detailsSchema=z.object({person:z.string().optional(),department:z.string().optional(),document:z.string().optional(),name:z.string().optional(),reserved:z.boolean().optional(),is_head:z.boolean().optional(),before:documentAccessSchema.optional(),after:documentAccessSchema.optional()});
export default async function AccessRegistry({searchParams}:{searchParams:Promise<{pagina?:string}>}){
  const {client,active}=await activeCompany();
  if(!active||active.role!=='owner') notFound();
  const parsed=z.coerce.number().int().min(1).max(100000).safeParse((await searchParams).pagina??1);
  if(!parsed.success) notFound();
  const page=parsed.data;
  const options=await companyData(client,active.company_id);
  function accessText(value:unknown){
    const entries=documentAccessSchema.parse(value);
    if(!entries.length) return 'Solo chi lo ha caricato';
    return entries.map(entry=>{
      const name=entry.kind==='company'?'Tutta l’azienda':entry.kind==='department'?options.departments.find(d=>d.id===entry.department_id)?.name??'Reparto eliminato':options.people.find(p=>p.user_id===entry.user_id)?.profiles.display_name??'Persona uscita dall’azienda';
      return `${name}: ${entry.access_level==='write'?'lettura e aggiornamento':'lettura'}`;
    }).join('; ');
  }
  const events=checked(await client.from('access_events').select('*').eq('company_id',active.company_id).order('occurred_at',{ascending:false}).order('id').range((page-1)*50,page*50));
  return <div className="stack"><header className="page-heading"><div><h1>Registro degli accessi</h1><p className="muted">Solo i titolari vedono questo registro. Gli eventi non si modificano e non si cancellano.</p></div><Link href="/azienda">Torna ad Azienda</Link></header>
    {!events.length&&<p>Nessuna modifica registrata.</p>}
    <ol className="stack">{events.slice(0,50).map(event=>{
      const details=detailsSchema.parse(event.details);
      return <li key={event.id} className="panel stack-small"><div className="row wrap"><h2>{eventLabels[event.event_type]??event.event_type}</h2><time dateTime={event.occurred_at}>{new Date(event.occurred_at).toLocaleString('it-IT')}</time></div>
        <p>Da {event.actor_name}</p><p>{[details.person,details.department??details.name,details.document].filter(Boolean).join(', ')}</p>
        {details.reserved!==undefined&&<p>Reparto {details.reserved?'riservato':'non riservato'}</p>}
        {details.is_head!==undefined&&<p>Incarico: {details.is_head?'capo reparto':'membro del reparto'}</p>}
        {event.event_type==='document_access_changed'&&<details><summary>Prima e dopo la modifica</summary><p>Prima: {accessText(details.before)}</p><p>Dopo: {accessText(details.after)}</p></details>}
      </li>;
    })}</ol>
    <nav aria-label="Pagine del registro" className="row">{page>1&&<Link href={`/azienda/registro?pagina=${page-1}`}>Pagina precedente</Link>}<span>Pagina {page}</span>{events.length>50&&<Link href={`/azienda/registro?pagina=${page+1}`}>Pagina successiva</Link>}</nav>
  </div>;
}
