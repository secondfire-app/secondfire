import {test} from './fixtures';
import {expect,type Page} from '@playwright/test';
import {createAgentDraft,saveAgentDraft,agentWorkshop,releaseAgentVersion,setAgentDocument,type DatabaseClient} from '../../packages/db/src/index';
import {PUBLIC_RESPONSE_NOTICE} from '../../packages/core/src/responses';
import {anonymous,checked,cleanup,sql} from '../helpers';
import {conversationFixture,documentFor,publishedAgent,room,type Person} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>,agent:string,shared:string;
async function login(page:Page,p:Person){await page.goto('/accesso');await page.getByLabel('Email',{exact:true}).fill(p.email);await page.getByLabel('Password',{exact:true}).fill(p.password);await page.getByRole('button',{name:'Entra',exact:true}).click();await expect(page).toHaveURL('/chat');}
async function send(page:Page,body:string){await page.getByLabel('Messaggio',{exact:true}).fill(body);await page.getByLabel('Messaggio',{exact:true}).press('Enter');}
test.beforeAll(async()=>{
 f=await conversationFixture();agent=await publishedAgent(f.owner,f.companyId);
 for(const [p,name] of [[f.author,'Sara Risposte'],[f.reader,'Luca Risposte']] as const)await sql`update public.profiles set display_name=${name} where id=${p.id}`;
 const privateFile=await documentFor(f.owner,f.companyId,'Sconto zaffiro riservato: 8 percento.');
 expect((await f.owner.client.rpc('set_document_access',{target_company:f.companyId,target_document:privateFile.document_id,entries:[{kind:'person',user_id:f.author.id}]})).error).toBeNull();
 const client=f.owner.client as DatabaseClient,v=await createAgentDraft(client,{companyId:f.companyId,agentId:agent});
 await saveAgentDraft(client,{companyId:f.companyId,agentId:agent,versionId:v,instructions:'Rispondi con le fonti, in italiano.',modelLevel:'standard',changeNote:''});
 await setAgentDocument(client,{companyId:f.companyId,versionId:v,documentId:privateFile.document_id,assigned:true});
 const w=await agentWorkshop(client,{companyId:f.companyId,agentId:agent});await releaseAgentVersion(client,{companyId:f.companyId,agentId:agent,versionId:v,fingerprint:w.fingerprint},false);
 shared=await room(f.author,f.companyId,[f.reader.id]);
 expect((await f.author.client.rpc('change_conversation_agent',{target_company:f.companyId,target_conversation:shared,target_agent:agent,adding:true})).error).toBeNull();
});
test.afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));});
test('uscita del passo: file condiviso citato a due persone, poi risposta privata con avviso pubblico',async({page,browser})=>{
 const context=await browser.newContext(),reader=await context.newPage();
 try{
  await page.setViewportSize({width:1440,height:960});await login(page,f.author);await login(reader,f.reader);await page.goto(`/stanze/${shared}`);await reader.goto(`/stanze/${shared}`);
  await expect(page.locator('.conversation-panel').getByRole('link',{name:'+ Nuova chat'})).toHaveCount(0);
  await expect(page.getByLabel('Cita un documento')).not.toBeVisible();
  await page.getByText('Allega file o testo',{exact:true}).click();await page.getByLabel('File',{exact:true}).setInputFiles({name:'Listino condiviso.txt',mimeType:'text/plain',buffer:Buffer.from('Listino kit roverella: prezzo 85 euro, consegna venerdì.')});await page.getByRole('button',{name:'Allega file',exact:true}).click();
  await expect(reader.locator('.attachment-list').getByText('Listino condiviso.txt',{exact:true})).toBeVisible();
  await send(page,'@Paolo Fantasia qual è il prezzo del kit roverella?');
  const answer=page.locator('li.message').filter({hasText:'dipendente virtuale'}).filter({hasText:'85 euro'});
  await expect(answer).toBeVisible();await expect(answer.getByRole('link').filter({hasText:'Listino condiviso.txt, versione 1, sezione'})).toBeVisible();
  await expect(reader.locator('li.message').filter({hasText:'dipendente virtuale'}).filter({hasText:'85 euro'})).toBeVisible();
  await page.screenshot({path:'.local/phase04b/room-public.png',fullPage:true});
  await send(page,'@Paolo Fantasia qual è lo sconto zaffiro riservato?');
  await expect(reader.locator('.message-text').getByText(PUBLIC_RESPONSE_NOTICE,{exact:true})).toBeVisible();
  const privateAnswer=page.locator('li.private-message').filter({hasText:'8 percento'});
  await expect(privateAnswer.getByText('Risposta privata, la vedi solo tu',{exact:true})).toBeVisible();
  await expect(privateAnswer.getByText('Per farla leggere a tutti scrivila tu nella stanza',{exact:true})).toBeVisible();
  await expect(privateAnswer.getByRole('link').filter({hasText:'Sconto zaffiro'})).toBeVisible();
  await expect(reader.getByText('8 percento',{exact:false})).toHaveCount(0);await expect(reader.locator('.message-source').filter({hasText:'zaffiro'})).toHaveCount(0);
  await page.screenshot({path:'.local/phase04b/room-private.png',fullPage:true});await reader.screenshot({path:'.local/phase04b/room-other-person.png',fullPage:true});
 }finally{await context.close();}
});
test('chat personale, flusso, Ferma e Riprova',async({page})=>{
 await login(page,f.author);await page.getByLabel('Agente',{exact:true}).selectOption(agent);await send(page,'Qual è lo sconto zaffiro riservato?');
 await expect(page).toHaveURL(/\/chat\/[a-f0-9-]+\?rispondi=/);
 await expect(page.getByRole('heading',{name:'Qual è lo sconto zaffiro riservato?',exact:true})).toBeVisible();
 await expect(page.locator('li.message:has(> .row > span)').filter({hasText:'8 percento'})).toBeVisible({timeout:30000});
 await expect(page.getByText('Per farla leggere a tutti scrivila tu nella stanza',{exact:true})).toHaveCount(0);
 await page.getByText('Allega file o testo',{exact:true}).click();await page.getByLabel('File',{exact:true}).setInputFiles({name:'Manuale lungo.txt',mimeType:'text/plain',buffer:Buffer.from('Manuale roverella. '+('Dettaglio roverella di fantasia per verificare il flusso. '.repeat(30)))});await page.getByRole('button',{name:'Allega file',exact:true}).click();
 await expect(page.locator('.attachment-list').getByText('Manuale lungo.txt',{exact:true})).toBeVisible();
 await send(page,'Manuale roverella dettaglio');
 const question=page.locator('li.message').filter({has:page.getByText('Manuale roverella dettaglio',{exact:true})});
 await expect(question.locator('.agent-response .message-text')).toContainText('Manuale roverella');
 const questionId=new URL(page.url()).searchParams.get('rispondi')!;
 await question.getByRole('button',{name:'Ferma',exact:true}).click();
 await expect(question.getByRole('alert').filter({hasText:'Risposta fermata.'})).toBeVisible();
 await expect.poll(async()=>{const [e]=await sql`select outcome from public.agent_executions where question_id=${questionId} order by created_at desc limit 1`;return e?.outcome;}).toBe('cancelled');
 await question.getByRole('button',{name:'Riprova',exact:true}).click();
 await expect(page.locator('li.message:has(> .row > span)').filter({hasText:'Dettaglio roverella'})).toBeVisible({timeout:30000});
 await page.screenshot({path:'.local/phase04b/personal.png',fullPage:true});
});
test('avviso all’80%, blocco al tetto, ripartenza e controlli solo al titolare',async({page,browser})=>{
 const context=await browser.newContext(),owner=await context.newPage();
 try{
  await login(owner,f.owner);await owner.goto('/azienda');
  expect((await f.owner.client.rpc('set_company_budget',{target_company:f.companyId,new_limit:100000})).error).toBeNull();
  await sql`insert into public.monthly_token_usage(company_id,month,used_tokens) values(${f.companyId},date_trunc('month',now() at time zone 'UTC')::date,80000) on conflict(company_id,month) do update set used_tokens=80000,reserved_tokens=0`;
  await owner.reload();await expect(owner.getByText('Hai raggiunto l’80% del tetto mensile dei consumi.',{exact:true})).toBeVisible();
  await sql`update public.monthly_token_usage set used_tokens=100000 where company_id=${f.companyId}`;
  await login(page,f.author);await page.goto('/azienda');await expect(page.getByLabel('Tetto mensile in unità di testo')).toHaveCount(0);await page.goto(`/stanze/${shared}`);
  await send(page,'@Paolo Fantasia prezzo kit roverella');await expect(page.getByRole('alert').filter({hasText:'tetto mensile'})).toBeVisible();
  await owner.getByLabel('Tetto mensile in unità di testo').fill('1000000');await owner.getByRole('button',{name:'Salva tetto',exact:true}).click();await expect(owner.getByText('Tetto mensile aggiornato.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Riprova',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'tetto mensile'})).toHaveCount(0);
  await expect.poll(async()=>{const [e]=await sql`select e.outcome from public.agent_executions e join public.messages m on m.id=e.question_id where e.company_id=${f.companyId} and m.body='@Paolo Fantasia prezzo kit roverella' order by e.created_at desc limit 1`;return e?.outcome;}).toBe('completed');
 }finally{await context.close();}
});
test('un browser non invia su un canale pubblico usando il nome privato di un collega',async({page})=>{
 await login(page,f.author);
 const client=anonymous(),events:unknown[]=[];await client.realtime.setAuth(checked(await f.reader.client.auth.getSession()).session!.access_token);
 const topic=`koala:${f.companyId}:${f.reader.id}`,channel=client.channel(topic,{config:{private:true}}).on('broadcast',{event:'changed'},e=>events.push(e.payload));
 await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Iscrizione scaduta')),8000);channel.subscribe(status=>{if(status==='SUBSCRIBED'){clearTimeout(timer);resolve();}});});
 try{
  const result=await page.evaluate(async({url,key,topic})=>{
   const socket=new WebSocket(url.replace('http','ws')+'/realtime/v1/websocket?apikey='+encodeURIComponent(key)+'&vsn=1.0.0');
   return new Promise<string>(resolve=>{const timer=setTimeout(()=>{socket.close();resolve('timeout');},5000);
    socket.onopen=()=>socket.send(JSON.stringify({topic:'realtime:'+topic,event:'phx_join',payload:{config:{broadcast:{ack:true,self:true},presence:{enabled:false},private:false}},ref:'1'}));
    socket.onmessage=e=>{const data=JSON.parse(e.data);if(data.event==='phx_reply'&&data.ref==='1'){
     if(data.payload.status!=='ok'){clearTimeout(timer);socket.close();resolve('denied');return;}
     socket.send(JSON.stringify({topic:'realtime:'+topic,event:'broadcast',payload:{type:'broadcast',event:'changed',payload:{attack:'forged-public-channel'}},ref:'2'}));
    }if(data.event==='phx_reply'&&data.ref==='2'){clearTimeout(timer);socket.close();resolve('sent');}};
   });
  },{url:process.env.NEXT_PUBLIC_SUPABASE_URL!,key:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,topic});
  expect(['sent','denied']).toContain(result);await new Promise(resolve=>setTimeout(resolve,700));expect(JSON.stringify(events)).not.toContain('forged-public-channel');
 }finally{await client.removeChannel(channel);}
});
