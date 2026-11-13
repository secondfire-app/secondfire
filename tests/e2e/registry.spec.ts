import {test} from './fixtures';
import {expect} from '@playwright/test';
import {checked,cleanup,company,person,sql} from '../helpers';
// Un evento salvato male non deve impedire al titolare di leggere il registro.
type Person=Awaited<ReturnType<typeof person>>;
let owner:Person,companyId:string,departmentId:string;
test.beforeAll(async()=>{
  owner=await person('owner-registry');
  companyId=await company(owner.id,'Registro Robusto');
  departmentId=checked(await owner.client.from('departments').insert({company_id:companyId,name:'Commerciale'}).select().single()).id;
  // Solo il proprietario del database locale scrive eventi a mano, per la prova.
  await sql`insert into public.access_events(company_id,actor_name,event_type,occurred_at,details) values
    (${companyId},'Prova guasta','document_access_changed',now()-interval '2 minutes',${sql.json({before:5,after:'non un elenco'})}),
    (${companyId},'Prova maiuscole','document_access_changed',now()-interval '1 minute',${sql.json({document:'Listino inventato',before:[],after:[{kind:'department',department_id:departmentId.toUpperCase(),access_level:'read',user_id:null,department_name:'Commerciale storico'}]})})`;
});
test.afterAll(async()=>{await cleanup([companyId],[owner.id]);});
test('il registro mostra una riga semplice per l’evento guasto e legge gli identificativi maiuscoli',async({page})=>{
  await page.goto('/accesso');
  await page.getByLabel('Email',{exact:true}).fill(owner.email);
  await page.getByLabel('Password',{exact:true}).fill(owner.password);
  await page.getByRole('button',{name:'Entra',exact:true}).click();
  await expect(page).toHaveURL('/chat');
  await page.goto('/azienda');
  await expect(page.getByRole('heading',{name:'Persone e reparti'})).toBeVisible();
  await page.goto('/azienda/registro');
  await expect(page.getByRole('heading',{name:'Registro degli accessi'})).toBeVisible();
  await expect(page.getByText('non leggibile. Il registro originale resta conservato.',{exact:false})).toBeVisible();
  const readable=page.locator('li').filter({hasText:'Prova maiuscole'});
  await readable.getByText('Prima e dopo la modifica').click();
  await expect(readable.getByText('Dopo: Commerciale storico: lettura',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Reparto creato'})).toBeVisible();
});
