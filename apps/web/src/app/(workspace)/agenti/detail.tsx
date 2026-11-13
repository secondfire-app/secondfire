import { originLabels, versionLabels, type VersionStatus } from '@koala/core';
import type { listAgents, listAgentVersions, agentWorkshop, DatabaseClient } from '@koala/db';
import {AssignedDocuments} from './documents';
import { ActionForm } from '@/components/action-form';
import { ConfirmAction } from '@/components/confirm-action';
import { Input } from '@/components/ui/input';
import { saveAgent, addDraft, saveDraft, publishVersion, restoreVersion } from './actions';
type Agent = Awaited<ReturnType<typeof listAgents>>[number];
type Versions = Awaited<ReturnType<typeof listAgentVersions>>;
function Fields({agent, versionId}: {agent: Agent; versionId?: string}) {
  return <><input type="hidden" name="companyId" value={agent.company_id}/><input type="hidden" name="agentId" value={agent.id}/>{versionId && <input type="hidden" name="versionId" value={versionId}/>}</>;
}
export function AgentDetail({agent, versions, origin, restorations, fingerprint, client}: {agent: Agent; versions: Versions; client: DatabaseClient} & Omit<Awaited<ReturnType<typeof agentWorkshop>>, 'versions'>) {
  const draft = versions.find(version => version.status === 'draft');
  const published = versions.find(version => version.status === 'published');
  return <article className="panel agent-detail" aria-label={`Scheda ${agent.name}`}>
    <header className="row"><div className="row"><span className="avatar" aria-hidden="true">{agent.name.slice(0,1)}</span><div className="break"><h2>{agent.name}</h2><p className="small muted">{agent.role}. {originLabels[origin]}.</p></div></div></header>
    {agent.description && <p className="muted break">{agent.description}</p>}
    <details><summary>Modifica scheda</summary><ActionForm action={saveAgent} submit="Salva scheda"><Fields agent={agent}/>
      <label htmlFor="edit-name">Nome</label><Input id="edit-name" name="name" defaultValue={agent.name} required maxLength={100}/>
      <label htmlFor="edit-role">Ruolo</label><Input id="edit-role" name="role" defaultValue={agent.role} required maxLength={160}/>
      <label htmlFor="edit-description">Descrizione</label><Input id="edit-description" name="description" defaultValue={agent.description} maxLength={1000}/>
    </ActionForm></details>
    <div className="agent-columns divider"><div className="stack">
      <section className="stack-small"><h3 className="eyebrow">Istruzioni</h3>
        {draft ? <ActionForm key={draft.id} action={saveDraft} submit="Salva bozza"><Fields agent={agent} versionId={draft.id}/>
          <label htmlFor="instructions">Istruzioni della bozza {draft.version_number}</label><textarea key={`instructions-${draft.instructions}`} id="instructions" name="instructions" defaultValue={draft.instructions} maxLength={50000}/>
          <label htmlFor="model-level">Livello di modello</label><select key={`level-${draft.model_level}`} id="model-level" name="modelLevel" defaultValue={draft.model_level}><option value="standard">Standard</option><option value="advanced">Avanzato</option></select>
          <p className="small muted">Il modello preciso sarà scelto da Koala.</p>
          <label htmlFor="change-note">Nota di cambiamento</label><Input key={`note-${draft.change_note}`} id="change-note" name="changeNote" defaultValue={draft.change_note} maxLength={1000}/>
        </ActionForm> : <><p className="muted">{published?.instructions || 'Nessuna istruzione salvata.'}</p><ActionForm action={addDraft} submit="Crea nuova bozza"><Fields agent={agent}/></ActionForm><p className="small muted">La nuova bozza copia la versione pubblicata.</p></>}
      </section>
      <AssignedDocuments client={client} companyId={agent.company_id} versions={versions}/>
    </div><div className="stack">
      <section className="stack-small"><h3 className="eyebrow">Versioni</h3><ol className="versions">{versions.map(version => <li className="version-card" key={version.id}>
        <div className="row wrap"><strong>Versione {version.version_number}</strong><span className={`badge badge-${version.status}`}>{versionLabels[version.status as VersionStatus]}</span></div>
        <p className="small muted">{version.status === 'draft' ? 'Creata' : 'Pubblicata'} il {new Date(version.published_at ?? version.created_at).toLocaleDateString('it-IT')}</p>
        <p className="small break">{version.change_note || 'Nessuna nota.'}</p>
        {version.status !== 'draft' && <details><summary className="small">Leggi istruzioni e livello</summary><pre>{version.instructions || 'Nessuna istruzione.'}</pre><p className="small">Livello {version.model_level === 'advanced' ? 'avanzato' : 'standard'}</p></details>}
        {version.status === 'previous' && <ConfirmAction action={restoreVersion} label={`Ritira e torna alla versione ${version.version_number}`} message={`La versione ${version.version_number} tornerà pubblicata. La versione attuale resterà nello storico.`}><Fields agent={agent} versionId={version.id}/></ConfirmAction>}
      </li>)}</ol></section>
      {draft && <ConfirmAction primary action={publishVersion} label={`Pubblica la versione ${draft.version_number}`} message="Verrà pubblicata la bozza salvata. Dopo la pubblicazione le sue istruzioni saranno immutabili."><Fields agent={agent} versionId={draft.id}/><input type="hidden" name="fingerprint" value={fingerprint}/></ConfirmAction>}
      {restorations.length > 0 && <section className="stack-small"><h3>Ritiri</h3>{restorations.map(event => <p className="small" key={event.id}>Da versione {versions.find(v => v.id === event.from_version_id)?.version_number} a {versions.find(v => v.id === event.to_version_id)?.version_number}, {event.profiles?.display_name ?? 'Utente eliminato'}, {new Date(event.restored_at).toLocaleString('it-IT')}</p>)}</section>}
      <section className="stack-small divider"><h3 className="eyebrow">Prove</h3><p className="muted">In arrivo</p></section>
    </div></div>
  </article>;
}
