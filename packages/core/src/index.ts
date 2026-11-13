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
export const acceptanceSchema = z.object({ invitationId: z.uuid(), password: passwordSchema });
export const departmentSchema = z.object({ companyId: companyIdSchema, name: nameSchema });
export const departmentIdSchema = z.object({ companyId: companyIdSchema, departmentId: z.uuid() });
export const renameDepartmentSchema = departmentIdSchema.extend({ name: nameSchema });
export const roleChangeSchema = z.object({ companyId: companyIdSchema, userId: z.uuid(), role: roleSchema });
export const assignmentSchema = departmentIdSchema.extend({ userId: z.uuid(), isHead: z.boolean() });
export const unassignmentSchema = departmentIdSchema.extend({ userId: z.uuid() });
export const invitationCallbackSchema = z.object({ invitation: z.uuid(), token_hash: z.string().min(1).max(512), type: z.enum(['invite', 'email']) });

export function canManageCompany(role: Role): boolean {
  return role === 'owner' || role === 'admin';
}
export function canChangeRole(actor: Role, target: Role, next: Role, ownerCount: number): boolean {
  if (!canManageCompany(actor)) return false;
  if (actor === 'admin' && target === 'owner') return false;
  return !(target === 'owner' && next !== 'owner' && ownerCount <= 1);
}

const errorMessages: Record<string, string> = {
  '23505': 'Esiste già una voce con questi dati.',
  '23503': 'Il reparto contiene persone oppure il collegamento non è valido.',
  '42501': 'Non hai il permesso di eseguire questa operazione.',
  P0001: 'Operazione non consentita: verifica i titolari e i dati inseriti.',
};
export function userMessage(error: unknown): string {
  const parsed = z.object({ code: z.string() }).safeParse(error);
  return (parsed.success && errorMessages[parsed.data.code]) || 'Operazione non riuscita. Riprova.';
}
