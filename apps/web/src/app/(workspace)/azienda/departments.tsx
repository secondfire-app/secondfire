import type { companyData } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { addAssignment, addDepartment, editDepartment, removeAssignment, removeDepartment } from './actions';
type Data = Awaited<ReturnType<typeof companyData>>;
function DepartmentFields({ companyId, departmentId }: { companyId: string; departmentId: string }) {
  return <><input type="hidden" name="companyId" value={companyId} /><input type="hidden" name="departmentId" value={departmentId} /></>;
}
export function Departments({ data, companyId, editable }: { data: Data; companyId: string; editable: boolean }) {
  return <section aria-labelledby="departments-title" className="space-y-4">
    <h2 id="departments-title" className="text-xl font-semibold">Reparti</h2>
    {editable && <ActionForm action={addDepartment} submit="Crea reparto" className="rounded-lg border border-stone-200 bg-white p-4">
      <input type="hidden" name="companyId" value={companyId} />
      <label htmlFor="department-name">Nome del reparto</label><Input id="department-name" name="name" required maxLength={100} />
    </ActionForm>}
    {data.departments.length === 0 && <p className="text-sm text-stone-600">Non ci sono ancora reparti.</p>}
    {data.departments.map(department => {
      const assignments = data.assignments.filter(assignment => assignment.department_id === department.id);
      return <article key={department.id} className="space-y-4 rounded-lg border border-stone-200 bg-white p-4">
        <h3 className="text-lg font-semibold">{department.name}</h3>
        {editable && <details><summary className="cursor-pointer text-sm underline">Gestisci reparto</summary>
          <div className="mt-4 space-y-5"><ActionForm action={editDepartment} submit="Rinomina reparto">
            <DepartmentFields companyId={companyId} departmentId={department.id} />
            <label htmlFor={`rename-${department.id}`}>Nuovo nome del reparto</label><Input id={`rename-${department.id}`} name="name" defaultValue={department.name} required maxLength={100} />
          </ActionForm>
          {assignments.length === 0 ? <ActionForm action={removeDepartment} submit="Elimina reparto vuoto"><DepartmentFields companyId={companyId} departmentId={department.id} /></ActionForm> : <p className="text-sm text-stone-600">Per eliminare il reparto, rimuovi prima tutte le persone.</p>}
          <ActionForm action={addAssignment} submit="Salva assegnazione">
            <DepartmentFields companyId={companyId} departmentId={department.id} />
            <label htmlFor={`person-${department.id}`}>Persona da assegnare</label>
            <select id={`person-${department.id}`} name="userId">{data.people.map(person => <option key={person.user_id} value={person.user_id}>{person.profiles.display_name}</option>)}</select>
            <label className="flex items-center gap-2"><input type="checkbox" name="isHead" className="size-4" />Capo del reparto</label>
            <p className="text-xs text-stone-600">Puoi scegliere una persona già assegnata per modificarne l’incarico nel reparto.</p>
            <p className="text-xs text-stone-600">Ogni reparto ha al massimo un capo. Può esserlo solo chi in azienda è capo reparto, amministratore o titolare.</p>
          </ActionForm></div>
        </details>}
        <ul className="space-y-3">{assignments.map(assignment => <li key={assignment.user_id} className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
          <p className="text-sm">{data.people.find(person => person.user_id === assignment.user_id)?.profiles.display_name}{assignment.is_head ? ' · Capo reparto' : ''}</p>
          {editable && <ActionForm action={removeAssignment} submit="Rimuovi dal reparto">
            <DepartmentFields companyId={companyId} departmentId={department.id} /><input type="hidden" name="userId" value={assignment.user_id} />
          </ActionForm>}
        </li>)}</ul>
      </article>;
    })}
  </section>;
}
