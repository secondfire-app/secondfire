'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { acceptanceSchema, passwordChoiceSchema, userMessage } from '@koala/core';
import { acceptInvitation, markFirstPasswordSaved, needsPassword, type DatabaseClient } from '@koala/db';
import { requireUser, COMPANY_COOKIE } from '@/lib/session';
import type { FormState } from '@/components/action-form';
const PASSWORD_ERROR = 'Scegli una password da 12 a 128 caratteri.';
// Chi ha già un account accetta senza toccare la password. Chi è nuovo la sceglie,
// ma viene salvata solo dopo che l'invito è stato accettato.
export async function accept(_previous: FormState, form: FormData): Promise<FormState> {
  const input = acceptanceSchema.safeParse({ invitationId: form.get('invitationId') });
  if (!input.success) return { error: 'Invito non valido, già usato o scaduto. Chiedi un nuovo invito.' };
  const { client } = await requireUser(true);
  let firstPassword: string | undefined;
  try {
    if (await needsPassword(client)) {
      const password = passwordChoiceSchema.safeParse({ password: form.get('password') });
      if (!password.success) return { error: PASSWORD_ERROR };
      firstPassword = password.data.password;
    }
  } catch (error) {
    console.error('invitation_password_check_failed', { message: userMessage(error) });
    return { error: 'Operazione non riuscita. Riprova.' };
  }
  try {
    const companyId = await acceptInvitation(client, input.data.invitationId);
    (await cookies()).set(COMPANY_COOKIE, companyId, { httpOnly: true, sameSite: 'lax', path: '/' });
  } catch (error) {
    console.error('invitation_accept_failed', { message: userMessage(error) });
    return { error: 'Invito non valido, già usato o scaduto. Chiedi un nuovo invito.' };
  }
  if (firstPassword && !(await saveFirstPassword(client, firstPassword))) redirect('/invito/password?errore=1');
  redirect('/azienda');
}
// Recupero: invito accettato ma password non salvata. Vale solo per chi non ne ha ancora una.
export async function choosePassword(_previous: FormState, form: FormData): Promise<FormState> {
  const password = passwordChoiceSchema.safeParse({ password: form.get('password') });
  if (!password.success) return { error: PASSWORD_ERROR };
  const { client } = await requireUser(true);
  try {
    if (!(await needsPassword(client))) return { error: 'La tua password è già impostata.' };
  } catch (error) {
    console.error('password_check_failed', { message: userMessage(error) });
    return { error: 'Operazione non riuscita. Riprova.' };
  }
  if (!(await saveFirstPassword(client, password.data.password))) return { error: 'Password non accettata. Scegli una password diversa e riprova.' };
  redirect('/azienda');
}
async function saveFirstPassword(client: DatabaseClient, password: string): Promise<boolean> {
  const { error } = await client.auth.updateUser({ password });
  if (error) {
    console.error('first_password_failed', { code: error.code });
    return false;
  }
  try {
    await markFirstPasswordSaved(client);
  } catch (markError) {
    // La password è salvata: l'errore riguarda solo il segnaposto e resta nei log del server.
    console.error('first_password_mark_failed', { message: userMessage(markError) });
  }
  return true;
}
