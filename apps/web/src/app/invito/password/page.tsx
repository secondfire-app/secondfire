import { Brand } from '@/components/brand';
import { redirect } from 'next/navigation';
import { listCompanies, needsPassword } from '@koala/db';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { requireUser } from '@/lib/session';
import { choosePassword } from '../actions';
// Solo per chi ha accettato un invito ma non ha ancora una password.
export default async function ChoosePasswordPage({ searchParams }: { searchParams: Promise<{ errore?: string }> }) {
  const { client, user } = await requireUser(false, '/accesso?errore=invito');
  if (!(await listCompanies(client, user.id)).length) redirect('/accesso?errore=invito');
  if (!(await needsPassword(client))) redirect('/azienda');
  const failed = (await searchParams).errore !== undefined;
  return <main className="auth-layout"><Brand/><section className="panel auth-card stack">
    <h1>Scegli la tua password</h1>
    {failed && <p role="alert" className="error">L’invito è stato accettato, ma la password non è stata salvata. Scegline un’altra.</p>}
    <p className="muted">Almeno 12 caratteri. Questa password vale per tutte le tue aziende.</p>
    <ActionForm action={choosePassword} submit="Salva password">
      <label htmlFor="new-password">Nuova password</label>
      <Input id="new-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
    </ActionForm>
  </section></main>;
}
