'use server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { canManageCompany, companyIdSchema, invitationSchema, userMessage } from '@koala/core';
import { changeDepartmentReservation, changeAgentPermission, assignPerson, cancelInvitation, changeRole, createDepartment, createInvitation, deleteDepartment, listCompanies, renameDepartment, unassignPerson, type DatabaseClient } from '@koala/db';
import type { FormState } from '@/components/action-form';
import { adminClient } from '@/lib/admin';
import { publicEnvironment } from '@/lib/environment';
import { COMPANY_COOKIE, requireUser } from '@/lib/session';

type Mutation = (client: DatabaseClient, input: unknown) => Promise<unknown>;
async function mutate(form: FormData, operation: Mutation): Promise<FormState> {
  const { client, user } = await requireUser(true);
  const companyId = companyIdSchema.safeParse(form.get('companyId'));
  if (!companyId.success) return { error: 'Azienda non valida.' };
  try {
    const memberships = await listCompanies(client, user.id);
    const membership = memberships.find(row => row.company_id === companyId.data);
    if (!membership || !canManageCompany(membership.role)) return { error: 'Non hai il permesso di eseguire questa operazione.' };
    await operation(client, { ...Object.fromEntries(form), isHead: form.get('isHead') === 'on', enabled: form.get('enabled') === 'on' });
    revalidatePath('/', 'layout');
    return { success: 'Modifica salvata.' };
  } catch (error) {
    if (error instanceof z.ZodError) return { error: 'Controlla i dati inseriti e riprova.' };
    console.error('company_mutation_failed', { message: userMessage(error) });
    return { error: userMessage(error) };
  }
}
export async function addDepartment(_state: FormState, form: FormData) { return mutate(form, createDepartment); }
export async function editDepartment(_state: FormState, form: FormData) { return mutate(form, renameDepartment); }
export async function removeDepartment(_state: FormState, form: FormData) { return mutate(form, deleteDepartment); }
export async function editRole(_state: FormState, form: FormData) { return mutate(form, changeRole); }
export async function addAssignment(_state: FormState, form: FormData) { return mutate(form, assignPerson); }
export async function removeAssignment(_state: FormState, form: FormData) { return mutate(form, unassignPerson); }
export async function revokeInvitation(_state: FormState, form: FormData) {
  return mutate(form, (client, input) => cancelInvitation(client, z.object({ invitationId: z.uuid() }).parse(input).invitationId));
}
export async function invite(_state: FormState, form: FormData): Promise<FormState> {
  const input = invitationSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: 'Controlla email e ruolo del collega.' };
  const { client, user } = await requireUser(true);
  let invitationId: string | undefined;
  try {
    // La creazione con il client dell'utente verifica i permessi RLS prima di usare Auth Admin.
    const invitation = await createInvitation(client, input.data, user.id);
    invitationId = invitation.id;
    const redirectTo = `${publicEnvironment().APP_URL}/auth/confirm?invitation=${invitation.id}`;
    const result = await adminClient().auth.admin.inviteUserByEmail(input.data.email, { redirectTo });
    if (result.error?.code === 'email_exists' || result.error?.code === 'user_already_exists') {
      const existing = await client.auth.signInWithOtp({ email: input.data.email, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
      if (existing.error) throw existing.error;
    } else if (result.error) throw result.error;
    revalidatePath('/azienda');
    return { success: 'Invito inviato. Il collega riceverà il collegamento via email.' };
  } catch (error) {
    if (invitationId) {
      try { await cancelInvitation(client, invitationId); }
      catch (cleanupError) {
        console.error('invitation_cleanup_failed', { message: userMessage(cleanupError) });
        revalidatePath('/azienda');
        return { error: 'Invio non riuscito. Revoca l’invito in attesa prima di riprovare.' };
      }
    }
    console.error('invitation_send_failed', { message: userMessage(error) });
    return { error: userMessage(error) };
  }
}
export async function switchCompany(_state: FormState, form: FormData): Promise<FormState> {
  const companyId = companyIdSchema.safeParse(form.get('companyId'));
  if (!companyId.success) return { error: 'Azienda non valida.' };
  const { client, user } = await requireUser(true);
  try {
    const memberships = await listCompanies(client, user.id);
    if (!memberships.some(row => row.company_id === companyId.data)) return { error: 'Non appartieni a questa azienda.' };
    (await cookies()).set(COMPANY_COOKIE, companyId.data, { httpOnly: true, sameSite: 'lax', path: '/' });
    revalidatePath('/', 'layout');
    return {};
  } catch (error) { return { error: userMessage(error) }; }
}

export async function editAgentPermission(_state: FormState, form: FormData) { return mutate(form, changeAgentPermission); }

export async function editDepartmentReservation(_state: FormState, form: FormData) { return mutate(form, changeDepartmentReservation); }
