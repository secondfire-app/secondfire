import { redirect } from 'next/navigation';
import { needsPassword } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { requireUser } from '@/lib/session';
import { choosePassword } from '../actions';
// Solo per chi ha accettato un invito ma non ha ancora una password.
export default async function ChoosePasswordPage({ searchParams }: { searchParams: Promise<{ errore?: string }> }) {
  const { client } = await requireUser();
  if (!(await needsPassword(client))) redirect('/azienda');
  const failed = (await searchParams).errore !== undefined;
  return <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
    <h1 className="mb-3 text-2xl font-semibold">Scegli la tua password</h1>
    {failed && <p role="alert" className="mb-3 text-sm text-red-800">L’invito è stato accettato, ma la password non è stata salvata. Scegline un’altra.</p>}
    <p className="mb-6 text-sm text-stone-600">Almeno 12 caratteri. Questa password vale per tutte le tue aziende.</p>
    <ActionForm action={choosePassword} submit="Salva password">
      <label htmlFor="new-password">Nuova password</label>
      <Input id="new-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
    </ActionForm>
  </main>;
}
