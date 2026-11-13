import { z } from 'zod';
import { redirect } from 'next/navigation';
import { roleLabels } from '@koala/core';
import { invitationPreview } from '@/lib/invitation';
import { needsPassword } from '@koala/db';
import { Brand } from '@/components/brand';
import { ActionForm } from '@/components/action-form';
import { Input } from '@/components/ui/input';
import { requireUser } from '@/lib/session';
import { accept } from './actions';
export default async function InvitationPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const {client, user} = await requireUser(false, '/accesso?errore=invito');
  const input = z.uuid().safeParse((await searchParams).id);
  if (!input.success) redirect('/accesso?errore=invito');
  const preview = await invitationPreview(input.data, user);
  if (!preview) redirect('/accesso?errore=invito');
  const firstAccess = await needsPassword(client);
  return <main className="auth-layout"><Brand/><section className="panel auth-card invitation-card stack">
    <header className="stack-small"><h1>Entra in {preview.companies.name}</h1><p className="muted">{preview.profiles.display_name} ti ha invitato a lavorare nel team.</p></header>
    <dl className="notice stack-small"><div className="row"><dt>Azienda</dt><dd><strong>{preview.companies.name}</strong></dd></div><div className="row"><dt>Ruolo</dt><dd><strong>{roleLabels[preview.role]}</strong></dd></div></dl>
    <div className="field-group"><label htmlFor="invited-email">Email</label><Input id="invited-email" value={user.email ?? ''} readOnly/></div>
    <ActionForm action={accept} submit="Accetta invito"><input type="hidden" name="invitationId" value={input.data}/>
      {firstAccess ? <div className="field-group"><label htmlFor="new-password">Nuova password</label><Input id="new-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/><p className="small muted">Almeno 12 caratteri. Vale per tutte le tue aziende.</p></div> : <p className="muted">La tua password non cambia.</p>}
    </ActionForm><p className="small muted">L’invito vale fino al {new Date(preview.expires_at).toLocaleDateString('it-IT')}.</p>
  </section></main>;
}
