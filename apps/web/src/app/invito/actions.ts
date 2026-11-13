'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { acceptanceSchema, userMessage } from '@koala/core';
import { acceptInvitation } from '@koala/db';
import { requireUser, COMPANY_COOKIE } from '@/lib/session';
import type { FormState } from '@/components/action-form';
export async function accept(_previous: FormState, form: FormData): Promise<FormState> {
  const input = acceptanceSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: 'Scegli una password da 12 a 128 caratteri.' };
  const { client } = await requireUser(true);
  const { error } = await client.auth.updateUser({ password: input.data.password });
  if (error) return { error: 'Password non accettata. Scegli una password diversa e riprova.' };
  try {
    const companyId = await acceptInvitation(client, input.data.invitationId);
    (await cookies()).set(COMPANY_COOKIE, companyId, { httpOnly: true, sameSite: 'lax', path: '/' });
  } catch (error) {
    console.error('invitation_accept_failed', { message: userMessage(error) });
    return { error: 'Invito non valido, già usato o scaduto. Chiedi un nuovo invito.' };
  }
  redirect('/azienda');
}
