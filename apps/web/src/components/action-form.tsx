'use client';
import { useActionState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
export type FormState = { error?: string; success?: string };
export type FormAction = (previous: FormState, data: FormData) => Promise<FormState>;
export function ActionForm({ action, children, submit, className = '' }: { action: FormAction; children?: ReactNode; submit: string; className?: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  return <form action={formAction} className={`space-y-3 ${className}`}>
    <fieldset disabled={pending} className="space-y-3">{children}<Button type="submit" disabled={pending}>{pending ? 'Attendi…' : submit}</Button></fieldset>
    {state.error && <p role="alert" className="text-sm text-red-800">{state.error}</p>}
    {state.success && <p role="status" className="text-sm text-green-800">{state.success}</p>}
  </form>;
}
