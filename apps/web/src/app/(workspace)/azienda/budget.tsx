import {budgetWarning} from '@koala/core';
import {checked,type DatabaseClient} from '@koala/db';
import {adminClient} from '@/lib/admin';
import {initialTokenLimit} from '@/lib/responses';
import {ActionForm} from '@/components/action-form';
import {setBudget} from './budget-actions';
export async function CompanyBudget({client,companyId}:{client:DatabaseClient;companyId:string}){
 const initialized=await adminClient().rpc('ensure_company_budget',{target_company:companyId,initial_limit:initialTokenLimit()});if(initialized.error)throw initialized.error;
 const budget=checked(await client.from('company_token_budgets').select('monthly_limit').eq('company_id',companyId).single());
 const month=`${new Date().toISOString().slice(0,7)}-01`;
 const usage=await client.from('monthly_token_usage').select('used_tokens,reserved_tokens').eq('company_id',companyId).eq('month',month).maybeSingle();if(usage.error)throw usage.error;
 const used=usage.data?.used_tokens??0,reserved=usage.data?.reserved_tokens??0,status=budgetWarning(used,reserved,budget.monthly_limit);
 return <section className="panel stack-small" aria-labelledby="budget-title"><h2 id="budget-title">Consumi del mese</h2>
  <p>{used.toLocaleString('it-IT')} unità di testo consumate su {budget.monthly_limit.toLocaleString('it-IT')}.</p>
  <p className="small muted">Le unità di testo (token) misurano domande e risposte. {reserved.toLocaleString('it-IT')} prenotate per risposte in corso. Il mese cambia a mezzanotte UTC.</p>
  {status==='warning'&&<p role="status" className="notice">Hai raggiunto l’80% del tetto mensile dei consumi.</p>}
  {status==='reached'&&<p role="status" className="notice">Tetto mensile raggiunto. Le nuove risposte sono ferme. Aumenta il tetto per ripartire.</p>}
  <ActionForm action={setBudget} submit="Salva tetto"><input type="hidden" name="companyId" value={companyId}/><label>Tetto mensile in unità di testo<input name="limit" type="number" min="0" max="1000000000" required defaultValue={budget.monthly_limit}/></label></ActionForm>
 </section>;
}
