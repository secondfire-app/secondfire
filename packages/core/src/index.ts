import { z } from 'zod';

export const roles = ['owner', 'admin', 'department_head', 'member'] as const;
export const roleSchema = z.enum(roles);
export type Role = z.infer<typeof roleSchema>;
export const roleLabels: Record<Role, string> = { owner: 'Titolare', admin: 'Amministratore', department_head: 'Capo reparto', member: 'Membro' };
export const companyIdSchema = z.uuid();
export const nameSchema = z.string().trim().min(1).max(100);
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const passwordSchema = z.string().min(12).max(128);
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
export const invitationSchema = z.object({ companyId: companyIdSchema, email: emailSchema, role: roleSchema });
export const acceptanceSchema = z.object({ invitationId: z.uuid() });
export const passwordChoiceSchema = z.object({ password: passwordSchema });
export const departmentSchema = z.object({ companyId: companyIdSchema, name: nameSchema });
export const departmentIdSchema = z.object({ companyId: companyIdSchema, departmentId: z.uuid() });
export const renameDepartmentSchema = departmentIdSchema.extend({ name: nameSchema });
export const departmentReservationSchema = departmentIdSchema.extend({ enabled: z.boolean() });
export const roleChangeSchema = z.object({ companyId: companyIdSchema, userId: z.uuid(), role: roleSchema });
export const assignmentSchema = departmentIdSchema.extend({ userId: z.uuid(), isHead: z.boolean() });
export const unassignmentSchema = departmentIdSchema.extend({ userId: z.uuid() });
export const invitationCallbackSchema = z.object({ invitation: z.uuid(), token_hash: z.string().min(1).max(512), type: z.enum(['invite', 'email']) });

export function canManageCompany(role: Role): boolean {
  return role === 'owner' || role === 'admin';
}
// Solo un titolare concede il ruolo di titolare; un amministratore concede gli altri.
export function canGrantRole(actor: Role, role: Role): boolean {
  return canManageCompany(actor) && (role !== 'owner' || actor === 'owner');
}
export function grantableRoles(actor: Role): Role[] {
  return roles.filter(role => canGrantRole(actor, role));
}
export function canChangeRole(actor: Role, target: Role, next: Role, ownerCount: number): boolean {
  if (!canManageCompany(actor)) return false;
  if (actor === 'admin' && target === 'owner') return false;
  if (next !== target && !canGrantRole(actor, next)) return false;
  return !(target === 'owner' && next !== 'owner' && ownerCount <= 1);
}

const errorMessages: Record<string, string> = {
  '23505': 'Esiste già una voce con questi dati.',
  '23503': 'Il reparto contiene persone oppure il collegamento non è valido.',
  '42501': 'Non hai il permesso di eseguire questa operazione.',
  P0001: 'Operazione non consentita: verifica i titolari e i dati inseriti.',
  KM001: 'Può essere capo del reparto solo chi in azienda è capo reparto, amministratore o titolare.',
  KA001: 'La versione è cambiata. Ricarica la pagina e riprova.',
  KA002: 'Questa versione è immutabile. Crea una nuova bozza.',
  KA003: 'Le versioni non si cancellano.',
  KC001: 'Controlla le persone e il tipo di conversazione.',
  KC002: 'Scegli un agente pubblicato e presente nella conversazione.',
  KC003: 'Un messaggio inviato non si modifica.',
  KC004: 'Controlla i documenti citati nel messaggio.',
  KC005: 'Hai inviato troppi messaggi in poco tempo. Attendi un minuto e riprova.',
  KC007: 'Hai cambiato troppe persone o agenti in poco tempo. Attendi un minuto e riprova.',
  KC006: 'Hai creato troppe stanze nell’ultima ora. Riprova più tardi.',
  KA008: 'I documenti delle chat e delle stanze non si assegnano agli agenti.',
  KD001: 'I dati del documento non sono validi.',
  KD002: 'È già stata caricata una versione più recente. Ricarica la pagina prima di continuare.',
  KD003: 'Questo contenuto è già presente in un documento che puoi vedere. Non è stato caricato due volte.',
  KD004: 'Una versione non si modifica. Carica una nuova versione.',
  KD005: 'Questa versione è già pronta o in elaborazione. Ricarica la pagina.',
  KD006: 'Hai troppi caricamenti in attesa o non riusciti nelle ultime 24 ore. Riprova quelli esistenti o attendi prima di caricarne altri.',
  KA005: 'Una versione nuova deve essere la bozza successiva.',
  KA006: 'La bozza è cambiata dopo la lettura. Ricarica la pagina, rileggila e conferma di nuovo.',
  KA007: 'Solo il titolare può concedere o togliere il permesso di gestire gli agenti.',
  KA004: 'La versione non può essere pubblicata: controlla le prove richieste.',
  KM004: 'Per cambiare la tua appartenenza a un reparto, chiedi al titolare o a un altro amministratore.',
  KM005: 'Solo il titolare decide chi fa parte di un reparto riservato e ne cambia la riservatezza.',
  KM006: 'Il registro degli accessi non può essere modificato o cancellato.',
  KM003: 'Togli prima l’incarico di capo reparto',
  KM002: 'Il reparto ha già un capo. Togli prima l’incarico al capo attuale.',
};
export function userMessage(error: unknown): string {
  const parsed = z.object({ code: z.string() }).safeParse(error);
  return (parsed.success && errorMessages[parsed.data.code]) || 'Operazione non riuscita. Riprova.';
}

export * from './agents';
export * from './documents';
export * from './access-events';
export * from './conversations';
export * from './responses';
