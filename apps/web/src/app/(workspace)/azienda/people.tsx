import { canChangeRole, canGrantRole, canManageCompany, roleLabels, roles, type Role } from '@koala/core';
import type { companyData } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { editRole } from './actions';
type Data = Awaited<ReturnType<typeof companyData>>;
export function People({ data, companyId, actorRole }: { data: Data; companyId: string; actorRole: Role }) {
  const ownerCount = data.people.filter(person => person.role === 'owner').length;
  return <section aria-labelledby="people-title" className="space-y-4">
    <h2 id="people-title" className="text-xl font-semibold">Persone</h2>
    <ul className="divide-y rounded-lg border border-stone-200 bg-white">{data.people.map(person => {
      const departmentNames = data.assignments.filter(assignment => assignment.user_id === person.user_id).map(assignment => `${data.departments.find(department => department.id === assignment.department_id)?.name ?? 'Reparto'}${assignment.is_head ? ' (capo)' : ''}`);
      const editable = canManageCompany(actorRole) && !(actorRole === 'admin' && person.role === 'owner');
      return <li key={person.user_id} className="grid gap-4 p-4 lg:grid-cols-[1fr_230px]">
        <div><p className="break-all font-medium">{person.profiles.display_name}</p><p className="text-sm text-stone-600">{roleLabels[person.role]}</p><p className="mt-1 text-sm text-stone-600">{departmentNames.join(', ') || 'Nessun reparto'}</p></div>
        {editable && <ActionForm action={editRole} submit="Salva ruolo">
          <input type="hidden" name="companyId" value={companyId} /><input type="hidden" name="userId" value={person.user_id} />
          <label htmlFor={`role-${person.user_id}`}>Ruolo di {person.profiles.email}</label>
          <select key={person.role} id={`role-${person.user_id}`} name="role" defaultValue={person.role}>{roles.filter(role => role === person.role || canGrantRole(actorRole, role)).map(role => <option key={role} value={role} disabled={!canChangeRole(actorRole, person.role, role, ownerCount)}>{roleLabels[role]}</option>)}</select>
        </ActionForm>}
      </li>;
    })}</ul>
  </section>;
}
