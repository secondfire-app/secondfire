import { Brand } from '@/components/brand';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { login } from './actions';
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ errore?: string }> }) {
  const { errore } = await searchParams;
  return <main className="auth-layout"><Brand /><section className="panel auth-card stack">
    <header className="stack-small"><h1>Entra in Koala Manager</h1><p className="muted">Usa l’email con cui sei stato invitato.</p></header>
    {errore && <p role="alert" className="error">{errore === 'uscita' ? 'Uscita non riuscita. Riprova.' : 'Invito non valido o scaduto. Chiedi un nuovo invito.'}</p>}
    <ActionForm action={login} submit="Entra">
      <div className="field-group"><label htmlFor="email">Email</label><Input id="email" name="email" type="email" autoComplete="email" required /></div>
      <div className="field-group"><label htmlFor="password">Password</label><Input id="password" name="password" type="password" autoComplete="current-password" required maxLength={128} /></div>
    </ActionForm>
    <div className="divider small muted"><p>Si accede solo su invito.</p><p>Hai ricevuto un invito? Apri il collegamento nell’email e scegli la tua password.</p></div>
  </section></main>;
}
