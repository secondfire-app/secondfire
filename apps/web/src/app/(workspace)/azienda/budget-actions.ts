'use server';
import {revalidatePath} from 'next/cache';
import {budgetInputSchema,userMessage} from '@koala/core';
import {requireUser} from '@/lib/session';
import type {FormState} from '@/components/action-form';
export async function setBudget(_state:FormState,form:FormData):Promise<FormState>{
 const {client}=await requireUser(true),data=budgetInputSchema.safeParse(Object.fromEntries(form));
 if(!data.success)return {error:'Inserisci un tetto mensile valido.'};
 const result=await client.rpc('set_company_budget',{target_company:data.data.companyId,new_limit:data.data.limit});
 if(result.error){console.error('company_budget_failed',{code:result.error.code});return {error:userMessage(result.error)};}
 revalidatePath('/azienda');return {success:'Tetto mensile aggiornato.'};
}
