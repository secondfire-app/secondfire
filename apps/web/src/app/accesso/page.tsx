import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { login } from './actions';
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ errore?: string }> }) {
  const { errore } = await searchParams;
  return <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
    <p className="mb-3 text-sm font-semibold text-green-800">Koala Manager</p>
    <h1 className="mb-2 text-2xl font-semibold">Accedi a Koala Manager</h1>
    <p className="mb-8 text-sm text-stone-600">Si accede solo su invito.</p>
    {errore && <p role="alert" className="mb-4 text-red-800">{errore === 'uscita' ? 'Uscita non riuscita. Riprova.' : 'Invito non valido o scaduto. Chiedi un nuovo invito.'}</p>}
    <ActionForm action={login} submit="Entra">
      <div><label htmlFor="email">Email</label><Input id="email" name="email" type="email" autoComplete="email" required /></div>
      <div><label htmlFor="password">Password</label><Input id="password" name="password" type="password" autoComplete="current-password" required maxLength={128} /></div>
    </ActionForm>
  </main>;
}
