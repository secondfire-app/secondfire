import { z } from 'zod';
import { redirect } from 'next/navigation';
import { needsPassword } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { requireUser } from '@/lib/session';
import { accept } from './actions';
export default async function InvitationPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { client } = await requireUser();
  const input = z.uuid().safeParse((await searchParams).id);
  if (!input.success) redirect('/accesso?errore=invito');
  const firstAccess = await needsPassword(client);
  return <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
    <h1 className="mb-3 text-2xl font-semibold">Accetta il tuo invito</h1>
    <p className="mb-6 text-sm text-stone-600">{firstAccess
      ? 'Scegli una password di almeno 12 caratteri. Questa password vale per tutte le tue aziende.'
      : 'Hai già un account: accetta l’invito per entrare nella nuova azienda. La tua password non cambia.'}</p>
    <ActionForm action={accept} submit="Accetta invito">
      <input type="hidden" name="invitationId" value={input.data} />
      {firstAccess && <><label htmlFor="new-password">Nuova password</label>
        <Input id="new-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></>}
    </ActionForm>
  </main>;
}
