'use client';
import {useId,useState} from 'react';
import type {DocumentAccess} from '@koala/core';
export type AccessOptions = {departments: {id:string;name:string;is_reserved:boolean}[];people: {user_id:string;profiles:{display_name:string;email:string}}[]};
export function AccessFields({options,entries=[],selfLabel='Solo io'}:{options:AccessOptions;entries?:DocumentAccess;selfLabel?:string}) {
  const id=useId();
  const [mode,setMode]=useState(entries.some(e=>e.kind==='company')?'company':entries.length?'selected':'self');
  const access=(kind:string,value?:string)=>entries.find(e=>e.kind===kind&&(e.kind==='company'||(e.kind==='department'?e.department_id:e.user_id)===value));
  return <div className="stack-small"><h3 className="eyebrow">Chi può vederlo</h3>
    {([['self',selfLabel],['company','Tutta l’azienda'],['selected','Persone e reparti']] as const).map(([value,label])=><label className="permission-toggle" key={value}><input type="radio" name="audience" value={value} checked={mode===value} onChange={()=>setMode(value)}/>{label}</label>)}
    {mode==='company'&&<label className="permission-toggle small"><input type="checkbox" name="write-company" defaultChecked={access('company')?.access_level==='write'}/>Può anche aggiornare il documento</label>}
    {mode==='selected'&&<div className="access-choices">{options.departments.map(department=><div key={department.id} className="stack-small"><label className="permission-toggle"><input type="checkbox" name="department" value={department.id} defaultChecked={!!access('department',department.id)}/>{department.name}</label><label className="permission-toggle small"><input type="checkbox" name={`write-department-${department.id}`} defaultChecked={access('department',department.id)?.access_level==='write'}/>Può anche aggiornare il documento</label>{!department.is_reserved&&<p className="small notice">Reparto non riservato: gli amministratori possono dare accesso al documento aggiungendo persone al reparto.</p>}</div>)}
      {options.people.map(person=><div key={person.user_id} className="stack-small"><label className="permission-toggle"><input type="checkbox" name="person" value={person.user_id} defaultChecked={!!access('person',person.user_id)}/>{person.profiles.display_name}</label><label className="permission-toggle small"><input type="checkbox" name={`write-person-${person.user_id}`} defaultChecked={access('person',person.user_id)?.access_level==='write'}/>Può anche aggiornare il documento</label></div>)}</div>}
    <p id={`${id}-note`} className="small muted">Chi ha caricato il documento può sempre leggerlo e aggiornarlo. Solo lui e il titolare ne cambiano l’accesso.</p>
  </div>;
}
