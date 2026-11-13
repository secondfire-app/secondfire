import Link from 'next/link';
import {canRetryVersion,processingLabels,documentAccessSchema,sameId,type DocumentAccess} from '@koala/core';
import {checked,documentPermissions,type listDocuments,type DatabaseClient} from '@koala/db';
import {ActionForm} from '@/components/action-form';
import {ConfirmAction} from '@/components/confirm-action';
import {AccessFields,type AccessOptions} from './access-fields';
import {archive,editAccess,retry,upload} from './actions';
type Document=Awaited<ReturnType<typeof listDocuments>>[number];
export function accessLabel(entries:Document['document_access'],options:AccessOptions) {
  if(!entries.length) return 'Solo chi lo ha caricato';
  return entries.map(entry=>entry.kind==='conversation'?'Membri della conversazione':entry.kind==='company'?'Tutta l’azienda':entry.kind==='department'?options.departments.find(d=>sameId(d.id,entry.department_id))?.name??'Reparto':options.people.find(p=>sameId(p.user_id,entry.user_id))?.profiles.display_name??'Persona').join(', ');
}
export async function DocumentDetail({document,client,options}:{document:Document;client:DatabaseClient;options:AccessOptions}) {
  const scope={companyId:document.company_id,documentId:document.id};
  const permissions=await documentPermissions(client,scope);
  const versions=[...document.document_versions].sort((a,b)=>b.version_number-a.version_number);
  const warnings=permissions.read?checked(await client.from('document_chunks').select('id,section,page_number,version_id').eq('company_id',document.company_id).eq('suspicious',true).in('version_id',versions.map(v=>v.id))):[];
  const fields= <><input type="hidden" name="companyId" value={document.company_id}/><input type="hidden" name="documentId" value={document.id}/></>;
  const entries:DocumentAccess=documentAccessSchema.parse(document.document_access.filter(entry=>entry.kind!=='conversation'));
  return <article className="panel stack document-detail" aria-label={`Scheda ${document.title}`}><div className="row wrap"><h2 className="break">{document.title}</h2><Link href="/documenti">Chiudi scheda</Link></div>
    <p className="muted">{permissions.read||permissions.manage?accessLabel(document.document_access,options):'Accesso riservato'}. Caricato da {document.profiles?.display_name??'Utente eliminato'}. {document.status==='archived'?'Archiviato, escluso dalla ricerca.':'Documento attivo.'}</p>
    {!permissions.read&&<p className="notice">Puoi vedere che il documento esiste. L’accesso ai contenuti non ti è stato concesso.</p>}
    {permissions.read&&<section className="stack-small"><h3>Versioni</h3><ol className="versions">{versions.map(version=><li className="version-card" key={version.id}><div className="row wrap"><strong>Versione {version.version_number}</strong><span className={`badge ${version.processing_status==='failed'?'badge-draft':''}`}>{processingLabels[version.processing_status]}</span></div><p className="small muted">{version.profiles?.display_name??'Utente eliminato'}, {version.file_name}, {Math.ceil(version.byte_size/1024)} KB, {new Date(version.created_at).toLocaleString('it-IT')}</p>
      {version.failure_reason&&<p role="alert" className="error small">{version.failure_reason}</p>}
      <Link href={`/documenti/scarica?azienda=${document.company_id}&versione=${version.id}`}>Scarica versione {version.version_number}</Link>
      {canRetryVersion(version)&&permissions.write&&<ActionForm action={retry} submit={`Riprova versione ${version.version_number}`}><input type="hidden" name="companyId" value={document.company_id}/><input type="hidden" name="versionId" value={version.id}/></ActionForm>}
    </li>)}</ol></section>}
    {warnings.length>0&&<section className="notice"><h3>Testo sospetto</h3><p>Alcuni pezzi contengono possibili istruzioni nascoste. È un primo controllo, non una garanzia.</p><ul>{warnings.map(w=><li key={w.id}>Versione {versions.find(v=>v.id===w.version_id)?.version_number}, {w.section}</li>)}</ul></section>}
    {permissions.write&&document.status==='active'&&<details><summary>Carica nuova versione</summary><ActionForm action={upload} submit="Carica nuova versione">{fields}<input type="hidden" name="expectedVersion" value={versions[0]?.version_number??0}/><label htmlFor="version-file">Nuovo file</label><input id="version-file" type="file" name="file" accept=".pdf,.txt,.md,.markdown" required/><p className="small muted">L’accesso resta quello del documento. La versione precedente resta disponibile se l’elaborazione fallisce.</p></ActionForm></details>}
    {permissions.manage&&<>{!document.conversation_id&&<details><summary>Gestisci accesso</summary><ActionForm action={editAccess} submit="Salva accesso">{fields}<AccessFields key={JSON.stringify(entries)} options={options} entries={entries} selfLabel="Solo chi lo ha caricato"/></ActionForm></details>}
      <ConfirmAction action={archive} label={document.status==='active'?'Archivia documento':'Riattiva documento'} message={document.status==='active'?'Il documento uscirà dalla ricerca. File e versioni resteranno disponibili per chi può leggerli.':'Il documento tornerà nella ricerca per chi può leggerlo.'}>{fields}<input type="hidden" name="status" value={document.status==='active'?'archived':'active'}/></ConfirmAction></>}
  </article>;
}
