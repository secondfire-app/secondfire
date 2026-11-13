import { canChangeRole, canGrantRole, canManageAgents, canManageCompany, roles, roleLabels, type Role } from '@koala/core';
import type { companyData } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { editRole, editAgentPermission } from './actions';
type Data = Awaited<ReturnType<typeof companyData>>;
export function People({data, companyId, actorRole, actorId}: {data: Data; companyId: string; actorRole: Role; actorId: string}) {
  const ownerCount = data.people.filter(person => person.role === 'owner').length;
  return <section aria-labelledby="people-title" className="stack-small">
    <div className="row"><h2 id="people-title">Persone</h2><p className="small muted">{data.people.length} attive, {data.invitations.length} inviti in attesa</p></div>
    {data.people.length === 0 && <p className="muted">Nessuna persona presente.</p>}
    <div className="person-row people-header eyebrow" aria-hidden="true"><span>Nome</span><span>Ruolo e reparto</span><span>Permesso agenti</span></div>
    <ul className="people-list">{data.people.map(person => {
      const assignments = data.assignments.filter(row => row.user_id === person.user_id);
      const departmentNames = assignments.map(row => `${data.departments.find(department => department.id === row.department_id)?.name ?? ''}${row.is_head ? ' (capo)' : ''}`);
      const editable = canManageCompany(actorRole) && !(actorRole === 'admin' && person.role === 'owner');
      return <li key={person.user_id} className="person-row">
        <div className="break"><strong>{person.profiles.display_name}</strong><p className="small muted">{person.profiles.email}</p></div>
        <div><p>{roleLabels[person.role]}</p><p className="small muted">{departmentNames.join(', ') || 'Nessun reparto'}</p></div>
        <div>{editable && person.user_id !== actorId && person.role !== 'owner' ? <ActionForm action={editAgentPermission} submit="Salva permesso">
          <input type="hidden" name="companyId" value={companyId}/><input type="hidden" name="userId" value={person.user_id}/>
          <label className="permission-toggle"><input key={String(person.can_manage_agents)} type="checkbox" role="switch" name="enabled" defaultChecked={person.can_manage_agents} aria-label={`Gestire gli agenti per ${person.profiles.email}`} />Gestire gli agenti</label>
        </ActionForm> : <label className="permission-toggle"><input type="checkbox" role="switch" checked={canManageAgents(person.role, person.can_manage_agents)} disabled aria-label={`Gestire gli agenti per ${person.profiles.email}`} />{person.role === 'owner' ? 'Sempre per il titolare' : 'Gestire gli agenti'}</label>}</div>
        {editable && <details><summary>Modifica ruolo</summary><div className="person-controls"><ActionForm action={editRole} submit="Salva ruolo">
          <input type="hidden" name="companyId" value={companyId}/><input type="hidden" name="userId" value={person.user_id}/>
          <label htmlFor={`role-${person.user_id}`}>Ruolo di {person.profiles.email}</label>
          <select key={person.role} id={`role-${person.user_id}`} name="role" defaultValue={person.role}>{roles.filter(role => role === person.role || canGrantRole(actorRole, role)).map(role => <option key={role} value={role} disabled={!canChangeRole(actorRole, person.role, role, ownerCount)}>{roleLabels[role]}</option>)}</select>
        </ActionForm></div></details>}
      </li>;
    })}</ul>
  </section>;
}
