import 'server-only';
import type { User } from '@supabase/supabase-js';
import { z } from 'zod';
import { adminClient } from './admin';
// Anteprima limitata all'identità verificata del destinatario. Non concede lettura
// generale degli inviti: RLS resta riservata a chi gestisce l'azienda.
export async function invitationPreview(invitationId: unknown, user: User) {
  const id = z.uuid().parse(invitationId);
  if (!user.email || !user.email_confirmed_at) return null;
  const {data, error} = await adminClient().from('invitations')
    .select('role, expires_at, companies(name), profiles!invitations_invited_by_fkey(display_name)')
    .eq('id', id).eq('email', user.email.toLowerCase()).gt('expires_at', new Date().toISOString()).maybeSingle();
  if (error) throw error;
  return data;
}
