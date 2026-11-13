'use client';
import { useId, useRef, type ReactNode } from 'react';
import { ActionForm, type FormAction } from './action-form';
import { Button } from './ui/button';
export function ConfirmAction({action, label, message, children, primary = false}: {action: FormAction; label: string; message: string; children: ReactNode; primary?: boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const confirmed: FormAction = async (state, form) => {
    const result = await action(state, form);
    if (!result.error) dialog.current?.close();
    return result;
  };
  return <><Button type="button" variant={primary ? 'default' : 'outline'} onClick={() => dialog.current?.showModal()}>{label}</Button>
    <dialog ref={dialog} className="confirmation" aria-labelledby={titleId}><div className="stack-small"><h2 id={titleId}>{label}?</h2><p>{message}</p></div>
      <ActionForm action={confirmed} submit="Conferma">{children}</ActionForm>
      <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>Annulla</Button>
    </dialog></>;
}
