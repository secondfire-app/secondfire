'use client';
import {useRouter} from 'next/navigation';
import { useActionState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
export type FormState = { error?: string; success?: string; responsePath?: string };
export type FormAction = (previous: FormState, data: FormData) => Promise<FormState>;
export function ActionForm({ action, children, submit, className = '' }: { action: FormAction; children?: ReactNode; submit: string; className?: string }) {
  const router=useRouter();
  const [state, formAction, pending] = useActionState(async(previous:FormState,data:FormData)=>{const result=await action(previous,data);if(result.responsePath)router.replace(result.responsePath);return result;}, {});
  return <form action={formAction} className={`action-form ${className}`}>
    <fieldset disabled={pending}>{children}<Button type="submit" disabled={pending}>{pending ? 'Attendi…' : submit}</Button></fieldset>
    {state.error && <p role="alert" className="error small">{state.error}</p>}
    {state.success && <p role="status" className="success small">{state.success}</p>}
  </form>;
}
