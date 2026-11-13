import { expect, it } from 'vitest';
import { accessEventLabels, accessListText, parseAccessEvent, removalCauseLabels, sameId } from './access-events';
import { canRetryVersion, userMessage } from './index';
const department = '4e9127df-3f03-4bbb-9760-2c5049e15150', person = '9a1c3e55-6f0b-4c1d-8e2f-3a4b5c6d7e8f';
const names = {departments: [{id: department, name: 'Contabilità'}], people: [{id: person, name: 'Lia Neri'}]};
const row = (details: unknown) => ({id: 'e1', event_type: 'document_access_changed', actor_name: 'Titolare', occurred_at: '2026-11-13T10:00:00Z', details});
it('evento leggibile con prima e dopo, identificativi confrontati senza maiuscole', () => {
  const parsed = parseAccessEvent(row({before: [], after: [{kind: 'department', department_id: department.toUpperCase(), access_level: 'write', user_id: null}, {kind: 'person', user_id: person, department_id: null, access_level: 'read'}]}));
  expect(parsed.readable).toBe(true);
  if (!parsed.readable) return;
  expect(accessListText(parsed.event.details.before, names)).toBe('Solo chi lo ha caricato');
  expect(accessListText(parsed.event.details.after, names)).toBe('Contabilità: lettura e aggiornamento; Lia Neri: lettura');
  expect(accessListText(undefined, names)).toBe('Non registrato');
  expect(accessListText([{kind: 'company', access_level: 'read'}, {kind: 'person', user_id: department, access_level: 'read'}, {kind: 'department', department_id: person, access_level: 'read'}], names))
    .toBe('Tutta l’azienda: lettura; Persona uscita dall’azienda: lettura; Reparto eliminato: lettura');
});
it.each([
  ['dopo non valido', row({after: 'falso'})],
  ['livello sconosciuto', row({after: [{kind: 'company', access_level: 'admin'}]})],
  ['dettagli assenti', {id: 'e2', event_type: 'department_created', actor_name: 'Titolare', occurred_at: '2026-11-13T10:00:00Z'}],
  ['riga non oggetto', 42],
])('evento non leggibile (%s) restituisce un segnaposto senza eccezioni', (_label, value) => {
  const parsed = parseAccessEvent(value);
  expect(parsed.readable).toBe(false);
});
it('il segnaposto conserva identificativo e data quando ci sono', () => {
  expect(parseAccessEvent(row({after: 5}))).toEqual({readable: false, id: 'e1', occurredAt: '2026-11-13T10:00:00Z'});
  expect(parseAccessEvent(null)).toEqual({readable: false, id: 'evento', occurredAt: null});
});
it('etichette e confronto degli identificativi', () => {
  expect(accessEventLabels.document_access_removed).toBe('Accesso al documento tolto');
  expect(removalCauseLabels.membership_removed).toContain('uscita');
  expect(sameId('ABC', 'abc')).toBe(true);
  expect(sameId(null, 'abc')).toBe(false);
});
it('versioni riprovabili: fallite, oppure ferme da oltre 10 minuti', () => {
  const now = Date.parse('2026-11-13T12:00:00Z');
  expect(canRetryVersion({processing_status: 'failed', processing_claimed_at: null, created_at: '2026-11-13T11:59:00Z'}, now)).toBe(true);
  expect(canRetryVersion({processing_status: 'processing', processing_claimed_at: '2026-11-13T11:49:00Z', created_at: '2026-11-13T11:00:00Z'}, now)).toBe(true);
  expect(canRetryVersion({processing_status: 'processing', processing_claimed_at: '2026-11-13T11:55:00Z', created_at: '2026-11-13T11:00:00Z'}, now)).toBe(false);
  expect(canRetryVersion({processing_status: 'processing', processing_claimed_at: null, created_at: '2026-11-13T11:00:00Z'}, now)).toBe(false);
  expect(canRetryVersion({processing_status: 'pending', processing_claimed_at: null, created_at: '2026-11-13T11:30:00Z'}, now)).toBe(true);
  expect(canRetryVersion({processing_status: 'ready', processing_claimed_at: null, created_at: '2026-11-13T10:00:00Z'}, now)).toBe(false);
});
it('nuovi messaggi dei caricamenti', () => {
  expect(userMessage({code: 'KD003'})).toContain('che puoi vedere');
  expect(userMessage({code: 'KD006'})).toContain('24 ore');
});

it('le fotografie usano i nomi storici dopo la rinomina del reparto e della persona',()=>{
 const parsed=parseAccessEvent(row({after:[{kind:'department',department_id:department,access_level:'read',department_name:'Commerciale storico'},{kind:'person',user_id:person,access_level:'read',person_name:'Persona storica'}]}));
 expect(parsed.readable).toBe(true);if(!parsed.readable)return;
 expect(accessListText(parsed.event.details.after,names)).toBe('Commerciale storico: lettura; Persona storica: lettura');
});
