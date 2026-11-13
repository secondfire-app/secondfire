import type { Role } from '@koala/core';
import type { companyData } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { addAssignment, addDepartment, editDepartment, editDepartmentReservation, removeAssignment, removeDepartment } from './actions';
type Data = Awaited<ReturnType<typeof companyData>>;
function DepartmentFields({ companyId, departmentId }: { companyId: string; departmentId: string }) {
  return <><input type="hidden" name="companyId" value={companyId} /><input type="hidden" name="departmentId" value={departmentId} /></>;
}
export function Departments({ data, companyId, editable, actorId, actorRole }: { data: Data; companyId: string; editable: boolean; actorId: string; actorRole: Role }) {
  return <section aria-labelledby="departments-title" className="stack">
    <h2 id="departments-title" className="">Reparti</h2>
    {editable && <ActionForm action={addDepartment} submit="Crea reparto" className="panel">
      <input type="hidden" name="companyId" value={companyId} />
      <label htmlFor="department-name">Nome del reparto</label><Input id="department-name" name="name" required maxLength={100} />
    </ActionForm>}
    {data.departments.length === 0 && <p className="small muted">Non ci sono ancora reparti.</p>}
    <div className="department-grid">{data.departments.map(department => {
      const assignments = data.assignments.filter(assignment => assignment.department_id === department.id);
      const canAssign = editable && (!department.is_reserved || actorRole === 'owner');
      return <article key={department.id} className="stack panel">
        <h3 className="">{department.name}</h3>
        {actorRole === 'owner' ? <ActionForm action={editDepartmentReservation} submit="Salva riservatezza"><DepartmentFields companyId={companyId} departmentId={department.id}/><label className="permission-toggle"><input type="checkbox" name="enabled" defaultChecked={department.is_reserved}/>Reparto riservato: solo il titolare decide chi ne fa parte</label></ActionForm> : <label className="permission-toggle small"><input type="checkbox" checked={department.is_reserved} disabled readOnly/>Reparto riservato: solo il titolare decide chi ne fa parte</label>}
        {editable && <details><summary className="small">Gestisci reparto</summary>
          <div className="stack divider"><ActionForm action={editDepartment} submit="Rinomina reparto">
            <DepartmentFields companyId={companyId} departmentId={department.id} />
            <label htmlFor={`rename-${department.id}`}>Nuovo nome del reparto</label><Input id={`rename-${department.id}`} name="name" defaultValue={department.name} required maxLength={100} />
          </ActionForm>
          {assignments.length === 0 && canAssign ? <ActionForm action={removeDepartment} submit="Elimina reparto vuoto"><DepartmentFields companyId={companyId} departmentId={department.id} /></ActionForm> : <p className="small muted">Per eliminare il reparto, rimuovi prima tutte le persone.</p>}
          {canAssign && <ActionForm action={addAssignment} submit="Salva assegnazione">
            <DepartmentFields companyId={companyId} departmentId={department.id} />
            <label htmlFor={`person-${department.id}`}>Persona da assegnare</label>
            <select id={`person-${department.id}`} name="userId">{data.people.filter(person => actorRole === 'owner' || person.user_id !== actorId).map(person => <option key={person.user_id} value={person.user_id}>{person.profiles.display_name}</option>)}</select>
            <label className="permission-toggle"><input type="checkbox" name="isHead" className="" />Capo del reparto</label>
            <p className="small muted">Puoi scegliere una persona già assegnata per modificarne l’incarico nel reparto.</p>
            <p className="small muted">Ogni reparto ha al massimo un capo. Può esserlo solo chi in azienda è capo reparto, amministratore o titolare.</p>
          </ActionForm>}</div>
        </details>}
        <ul className="stack-small">{assignments.map(assignment => <li key={assignment.user_id} className="row wrap divider">
          <p className="small">{data.people.find(person => person.user_id === assignment.user_id)?.profiles.display_name}{assignment.is_head ? ', Capo reparto' : ''}</p>
          {canAssign && (actorRole === 'owner' || assignment.user_id !== actorId) && <ActionForm action={removeAssignment} submit="Rimuovi dal reparto">
            <DepartmentFields companyId={companyId} departmentId={department.id} /><input type="hidden" name="userId" value={assignment.user_id} />
          </ActionForm>}
        </li>)}</ul>
      </article>;
    })}</div>
  </section>;
}
