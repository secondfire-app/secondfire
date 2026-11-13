'use client';
import { useActionState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
export type FormState = { error?: string; success?: string };
export type FormAction = (previous: FormState, data: FormData) => Promise<FormState>;
export function ActionForm({ action, children, submit, className = '' }: { action: FormAction; children?: ReactNode; submit: string; className?: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  return <form action={formAction} className={`action-form ${className}`}>
    <fieldset disabled={pending}>{children}<Button type="submit" disabled={pending}>{pending ? 'Attendi…' : submit}</Button></fieldset>
    {state.error && <p role="alert" className="error small">{state.error}</p>}
    {state.success && <p role="status" className="success small">{state.success}</p>}
  </form>;
}
