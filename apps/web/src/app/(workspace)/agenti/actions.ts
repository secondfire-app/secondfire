'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { userMessage } from '@koala/core';
import { setAgentDocument, editAgent, createAgent, createAgentDraft, saveAgentDraft, releaseAgentVersion, type DatabaseClient } from '@koala/db';
import { requireUser } from '@/lib/session';
import type { FormState } from '@/components/action-form';
type Operation = (client: DatabaseClient, input: unknown) => Promise<unknown>;
async function mutate(form: FormData, operation: Operation): Promise<FormState> {
  const {client} = await requireUser(true);
  try {
    await operation(client, Object.fromEntries(form));
    revalidatePath('/', 'layout');
    return {success: 'Modifica salvata.'};
  } catch (error) {
    return {error: error instanceof z.ZodError ? 'Controlla i dati inseriti e riprova.' : userMessage(error)};
  }
}
export async function addAgent(_state: FormState, form: FormData): Promise<FormState> {
  const {client} = await requireUser(true);
  let agentId: string;
  try { agentId = await createAgent(client, Object.fromEntries(form)); }
  catch (error) { return {error: error instanceof z.ZodError ? 'Inserisci nome e ruolo validi.' : userMessage(error)}; }
  revalidatePath('/', 'layout');
  redirect(`/agenti?id=${agentId}`);
}
export async function addDraft(_state: FormState, form: FormData) { return mutate(form, createAgentDraft); }
export async function saveDraft(_state: FormState, form: FormData) { return mutate(form, saveAgentDraft); }
export async function publishVersion(_state: FormState, form: FormData) { return mutate(form, (client,input) => releaseAgentVersion(client,input,false)); }
export async function restoreVersion(_state: FormState, form: FormData) { return mutate(form, (client,input) => releaseAgentVersion(client,input,true)); }

export async function saveAgent(_state: FormState, form: FormData) { return mutate(form, editAgent); }

export async function assignDocument(_state: FormState, form: FormData) { return mutate(form, (client,input) => setAgentDocument(client,{...(input as Record<string,unknown>),assigned:true})); }
export async function removeDocument(_state: FormState, form: FormData) { return mutate(form, (client,input) => setAgentDocument(client,{...(input as Record<string,unknown>),assigned:false})); }
