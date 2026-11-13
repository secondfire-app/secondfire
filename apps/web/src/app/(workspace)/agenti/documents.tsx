import {assignableDocuments} from '@koala/core';
import {checked,documentPermissions,listDocuments,type DatabaseClient,type listAgentVersions} from '@koala/db';
import {ActionForm} from '@/components/action-form';
import {assignDocument,removeDocument} from './actions';
export async function AssignedDocuments({client,companyId,versions}:{client:DatabaseClient;companyId:string;versions:Awaited<ReturnType<typeof listAgentVersions>>}) {
  const documents=await listDocuments(client,companyId);
  const readable=(await Promise.all(documents.map(async document=>({document,permissions:await documentPermissions(client,{companyId,documentId:document.id})})))).filter(row=>row.permissions.read);
  const assignments=versions.length?checked(await client.from('agent_version_documents').select('*').eq('company_id',companyId).in('agent_version_id',versions.map(v=>v.id))):[];
  return <section className="stack-small divider"><h3 className="eyebrow">Documenti assegnati</h3>{versions.map(version=>{
    const assigned=assignments.filter(row=>row.agent_version_id===version.id);
    const available=assignableDocuments(readable.map(row=>row.document)).filter(document=>!assigned.some(link=>link.document_id===document.id));
    return <details key={version.id} open={version.status==='draft'||version.status==='published'}><summary>Documenti della versione {version.version_number}</summary><div className="stack-small">
      {!assigned.length&&<p className="small muted">Nessun documento assegnato.</p>}
      {assigned.map(link=><div key={link.document_id} className="stack-small"><p>{readable.find(row=>row.document.id===link.document_id)?.document.title??'Documento non più accessibile'}</p>{version.status==='draft'&&<ActionForm action={removeDocument} submit="Togli documento"><input type="hidden" name="companyId" value={companyId}/><input type="hidden" name="versionId" value={version.id}/><input type="hidden" name="documentId" value={link.document_id}/></ActionForm>}</div>)}
      {version.status==='draft'&&available.length>0&&<ActionForm action={assignDocument} submit="Assegna documento"><input type="hidden" name="companyId" value={companyId}/><input type="hidden" name="versionId" value={version.id}/><label htmlFor={`document-${version.id}`}>Documento da assegnare</label><select id={`document-${version.id}`} name="documentId">{available.map(document=><option value={document.id} key={document.id}>{document.title}</option>)}</select></ActionForm>}
      {version.status==='draft'&&available.length===0&&<p className="small muted">Nessun altro documento accessibile da assegnare.</p>}
    </div></details>})}<p className="small muted">Ogni ricerca verifica l’accesso attuale della persona. La pubblicazione fissa questo elenco.</p></section>;
}
