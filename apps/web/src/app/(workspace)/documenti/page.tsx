import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {documentOriginLabels,processingLabels} from '@koala/core';
import {companyData,listDocuments} from '@koala/db';
import {ActionForm} from '@/components/action-form';
import {activeCompany} from '@/lib/session';
import {documentConfiguration} from '@/lib/documents';
import {AccessFields} from './access-fields';
import {DocumentDetail,accessLabel} from './detail';
import {DocumentSearch} from './search';
import {upload} from './actions';
export default async function DocumentsPage({searchParams}:{searchParams:Promise<{id?:string;q?:string;agente?:string}>}) {
  const {client,active}=await activeCompany();
  if(!active) notFound();
  const query=await searchParams;
  if(query.id&&!z.uuid().safeParse(query.id).success) notFound();
  const [documents,options]=await Promise.all([listDocuments(client,active.company_id),companyData(client,active.company_id)]);
  const selected=documents.find(document=>document.id===query.id);
  if(query.id&&!selected) notFound();
  const maxMb=Math.floor(documentConfiguration().maxBytes/1024/1024);
  return <div className="document-columns"><div className="stack"><header className="page-heading"><div><h1>Documenti</h1><p className="muted">Ogni documento dice da dove viene, la sua versione e chi può vederlo.</p></div></header><div className="table-scroll"><table className="documents-table"><thead><tr><th>Nome</th><th>Origine</th><th>Versione</th><th>Chi può vederlo</th><th>Stato</th></tr></thead><tbody>{documents.map(document=>{
      const latest=[...document.document_versions].sort((a,b)=>b.version_number-a.version_number)[0];
      return <tr key={document.id}><td><Link href={`/documenti?id=${document.id}`}>{document.title}</Link></td><td>{documentOriginLabels[document.origin]}</td><td>{latest?.version_number??'Riservata'}</td><td>{document.document_access.length||latest?accessLabel(document.document_access,options):'Accesso riservato'}</td><td>{document.status==='archived'?'Archiviato':latest?processingLabels[latest.processing_status]:'Contenuto riservato'}</td></tr>;
    })}</tbody></table></div>
      {!documents.length&&<p className="muted">Non ci sono ancora documenti che puoi vedere. Carica il primo per iniziare.</p>}
      <p className="notice small">Gli agenti usano un documento solo per le persone che possono vederlo. Carica soltanto dati inventati.</p>
      {selected&&<DocumentDetail document={selected} client={client} options={options}/>}
      <DocumentSearch client={client} companyId={active.company_id} query={query.q} agentId={query.agente}/>
    </div><aside className="panel document-upload stack"><h2>Carica un documento</h2><ActionForm action={upload} submit="Carica documento"><input type="hidden" name="companyId" value={active.company_id}/>
      <label htmlFor="document-file">Scegli il file dal computer</label><input id="document-file" className="file-drop" type="file" name="file" accept=".pdf,.txt,.md,.markdown" required/><p className="small muted">Testo, Markdown o PDF con testo, fino a {maxMb} MB. Scansioni e immagini non sono supportate.</p>
      <AccessFields options={options}/><div className="stack-small divider"><h3 className="eyebrow">Origine</h3><p>Caricato in Koala da te</p><h3 className="eyebrow">Versione</h3><p>Parte dalla versione 1</p></div>
      <p className="notice small">Dopo il caricamento Koala legge il file e lo rende cercabile. Lo stato e gli eventuali errori compaiono nella scheda.</p>
    </ActionForm></aside></div>;
}
