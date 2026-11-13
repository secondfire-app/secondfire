import { z } from 'zod';
import { documentAccessEntrySchema, type DocumentAccess } from './documents';
// Lettura difensiva del registro degli accessi: un evento non leggibile non deve mai
// impedire di mostrare gli altri.
export const accessEventLabels: Readonly<Record<string, string>> = {
  room_member_added: 'Persona entrata in una stanza', room_member_removed: 'Persona uscita da una stanza',
  department_created: 'Reparto creato', department_deleted: 'Reparto eliminato',
  department_member_added: 'Persona aggiunta al reparto', department_member_changed: 'Incarico nel reparto modificato',
  department_member_removed: 'Persona rimossa dal reparto', department_reservation_changed: 'Riservatezza del reparto modificata',
  document_access_changed: 'Accesso al documento modificato', document_access_removed: 'Accesso al documento tolto',
  agent_permission_granted: 'Permesso di gestire gli agenti concesso', agent_permission_revoked: 'Permesso di gestire gli agenti revocato',
};
export const removalCauseLabels: Readonly<Record<string, string>> = {
  department_deleted: 'il reparto è stato eliminato', membership_removed: 'la persona è uscita dall’azienda',
  document_deleted: 'il documento è stato eliminato', other: 'modifica di sistema',
};
const text = z.string().max(1000);
const snapshotEntry = documentAccessEntrySchema.and(z.object({department_name:text.optional(),person_name:text.optional()}));
const detailsSchema = z.object({
  person: text.optional(), department: text.optional(), document: text.optional(), name: text.optional(), cause: text.optional(),
  reserved: z.boolean().optional(), is_head: z.boolean().optional(),
  before: z.array(snapshotEntry).optional(), after: z.array(snapshotEntry).optional(), access: snapshotEntry.optional(),
});
const eventSchema = z.object({id: z.string(), event_type: z.string(), actor_name: text, occurred_at: z.string(), details: detailsSchema});
export type AccessEvent = z.infer<typeof eventSchema>;
export type ParsedAccessEvent = {readable: true; event: AccessEvent} | {readable: false; id: string; occurredAt: string | null};
export function parseAccessEvent(row: unknown): ParsedAccessEvent {
  const parsed = eventSchema.safeParse(row);
  if (parsed.success) return {readable: true, event: parsed.data};
  const fallback = z.object({id: z.string().catch('evento'), occurred_at: z.string().nullable().catch(null)}).catch({id: 'evento', occurred_at: null}).parse(row);
  return {readable: false, id: fallback.id, occurredAt: fallback.occurred_at};
}
export function sameId(left: string | null | undefined, right: string | null | undefined): boolean {
  return !!left && !!right && left.toLowerCase() === right.toLowerCase();
}
export type AccessNames = Readonly<{departments: readonly {id: string; name: string}[]; people: readonly {id: string; name: string}[]}>;
export function accessEntryText(entry: DocumentAccess[number] & {department_name?: string; person_name?: string}, names: AccessNames): string {
  const name = entry.kind === 'company' ? 'Tutta l’azienda'
    : entry.kind === 'department' ? entry.department_name ?? names.departments.find(item => sameId(item.id, entry.department_id))?.name ?? 'Reparto eliminato'
    : entry.person_name ?? names.people.find(item => sameId(item.id, entry.user_id))?.name ?? 'Persona uscita dall’azienda';
  return `${name}: ${entry.access_level === 'write' ? 'lettura e aggiornamento' : 'lettura'}`;
}
export function accessListText(entries: DocumentAccess | undefined, names: AccessNames): string {
  if (!entries) return 'Non registrato';
  if (!entries.length) return 'Solo chi lo ha caricato';
  return entries.map(entry => accessEntryText(entry, names)).join('; ');
}
