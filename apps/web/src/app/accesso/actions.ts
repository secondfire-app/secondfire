'use server';
import { redirect } from 'next/navigation';
import { loginSchema } from '@koala/core';
import { serverClient } from '@/lib/supabase';
import type { FormState } from '@/components/action-form';
export async function login(_previous: FormState, form: FormData): Promise<FormState> {
  const input = loginSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: 'Inserisci email e password valide.' };
  const client = await serverClient(true);
  const { error } = await client.auth.signInWithPassword(input.data);
  if (error) return { error: 'Email o password non corrette. Riprova.' };
  redirect('/azienda');
}
export async function logout(): Promise<void> {
  const { error } = await (await serverClient(true)).auth.signOut();
  if (error) redirect('/accesso?errore=uscita');
  redirect('/accesso');
}
