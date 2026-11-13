import {test} from './fixtures';
import {expect,type Page} from '@playwright/test';
import {checked,cleanup,sql} from '../helpers';
import {conversationFixture,documentFor,publishedAgent,room,type Person} from '../conversations';
let f:Awaited<ReturnType<typeof conversationFixture>>;
async function login(page:Page,user:Person){
 await page.goto('/accesso');await page.getByLabel('Email',{exact:true}).fill(user.email);await page.getByLabel('Password',{exact:true}).fill(user.password);
 await page.getByRole('button',{name:'Entra',exact:true}).click();await expect(page).toHaveURL('/chat');
}
test.beforeAll(async()=>{
 f=await conversationFixture();await publishedAgent(f.owner,f.companyId);
 for(const [p,name] of [[f.author,'Sara Fantasia'],[f.reader,'Luca Fantasia'],[f.third,'Fabio Fantasia']] as const)await sql`update public.profiles set display_name=${name} where id=${p.id}`;
});
test.afterAll(async()=>{if(f)await cleanup([f.companyId,f.otherCompany],f.people.map(p=>p.id));});
test('due sessioni, stanza con agente, file e testo in tempo reale, terzo escluso e chat personale',async({page,browser})=>{
 const second=await browser.newContext(),third=await browser.newContext();const reader=await second.newPage(),outsider=await third.newPage();
 try{
  await page.setViewportSize({width:1440,height:960});await login(page,f.author);await login(reader,f.reader);await login(outsider,f.third);
  await page.screenshot({path:'.local/phase04/home.png',fullPage:true});
  await page.getByRole('link',{name:'Stanze',exact:true}).click();await page.getByLabel('Titolo della stanza').fill('Offerta Cliente Fantasia');await page.getByRole('button',{name:'Crea stanza',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Offerta Cliente Fantasia',exact:true})).toBeVisible();const roomUrl=page.url();
  const creation=page.locator('.system-message').filter({hasText:'Stanza creata.'});
  await expect(creation.getByText('Evento della stanza',{exact:true})).toBeVisible();await expect(creation.getByText('Sistema',{exact:true})).toHaveCount(0);
  await page.getByText('Aggiungi una persona',{exact:true}).click();await page.getByLabel('Persona',{exact:true}).selectOption(f.reader.id);
  await expect(page.getByText('Messaggi che resteranno nascosti per questa persona: 0',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Aggiungi alla stanza',exact:true}).click();await expect(page.locator('.conversation-panel').getByText('Luca Fantasia',{exact:true})).toBeVisible();
  await expect(reader.getByRole('link',{name:'Offerta Cliente Fantasia',exact:false}).first()).toBeVisible();
  await reader.goto(roomUrl);await expect(reader.getByRole('heading',{name:'Offerta Cliente Fantasia'})).toBeVisible();
  await page.getByText('Aggiungi un agente',{exact:true}).click();await page.getByLabel('Agente',{exact:true}).selectOption({label:'Paolo Fantasia'});
  await page.locator('details').filter({has:page.getByText('Aggiungi un agente',{exact:true})}).getByRole('button',{name:'Aggiungi alla stanza',exact:true}).click();
  await expect(reader.locator('.conversation-panel').getByText('Paolo Fantasia',{exact:true})).toBeVisible();
  await page.getByLabel('Messaggio',{exact:true}).fill('Ciao @Pa');await page.getByRole('button',{name:'Paolo Fantasia, Commerciale',exact:true}).click();
  await page.getByLabel('Messaggio',{exact:true}).press('Shift+Enter');await page.getByLabel('Messaggio',{exact:true}).pressSequentially('Controlla il listino inventato.');await page.getByLabel('Messaggio',{exact:true}).press('Enter');
  await expect(reader.getByText('Controlla il listino inventato.',{exact:false})).toBeVisible();
  await expect(page.locator('.message-text').filter({hasText:'Non trovo un passaggio pertinente'})).toBeVisible();
  await page.getByText('Allega file o testo',{exact:true}).click();await page.getByLabel('File',{exact:true}).setInputFiles({name:'Listino stanza.txt',mimeType:'text/plain',buffer:Buffer.from('Listino inventato: kit roverella a ottanta euro.')});await page.getByRole('button',{name:'Allega file',exact:true}).click();
  await expect(reader.locator('.attachment-list').getByText('Listino stanza.txt',{exact:true})).toBeVisible();
  await expect(reader.locator('.attachment-list').getByText('Pronto',{exact:true})).toBeVisible();
  await reader.getByLabel('Messaggio',{exact:true}).fill('Ho letto il listino nella stanza.');await reader.getByLabel('Messaggio',{exact:true}).press('Enter');
  await expect(page.getByText('Ho letto il listino nella stanza.',{exact:true})).toBeVisible();
  await reader.getByText('Allega file o testo',{exact:true}).click();await reader.getByLabel('Titolo del testo',{exact:true}).fill('Nota dal magazzino');await reader.getByLabel('Testo da allegare',{exact:true}).fill('Nota inventata: venti kit disponibili da lunedì.');await reader.getByRole('button',{name:'Allega testo',exact:true}).click();
  await expect(page.locator('.attachment-list').getByText('Nota dal magazzino.txt',{exact:true})).toBeVisible();
  await expect(page.locator('.message-text').filter({hasText:'Nota inventata: venti kit disponibili da lunedì.'})).toBeVisible();
  await page.screenshot({path:'.local/phase04/room.png',fullPage:true});
  await outsider.goto(roomUrl);await expect(outsider.getByRole('heading',{name:'Pagina non trovata'})).toBeVisible();
  await outsider.goto('/stanze');await expect(outsider.getByRole('link',{name:'Offerta Cliente Fantasia',exact:false})).toHaveCount(0);
  await page.goto('/chat');await page.getByLabel('Messaggio',{exact:true}).fill('Piano organizzativo personale riservato');await page.getByLabel('Agente',{exact:true}).selectOption({label:'Paolo Fantasia'});await page.getByLabel('Messaggio',{exact:true}).press('Enter');
  await expect(page.getByText('Questa chat è tua: non è condivisa con i colleghi')).toBeVisible();const personalUrl=page.url();
  await page.screenshot({path:'.local/phase04/personal.png',fullPage:true});
  await reader.goto('/chat');await expect(reader.getByRole('link',{name:'Piano organizzativo personale riservato',exact:false})).toHaveCount(0);
  await reader.goto(personalUrl);await expect(reader.getByRole('heading',{name:'Pagina non trovata'})).toBeVisible();
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 }finally{await second.close();await third.close();}
});
test('avviso prima della citazione, fonte nascosta, messaggio privato e cancellazione',async({page,browser})=>{
 const shared=await room(f.author,f.companyId,[f.reader.id,f.third.id]);
 const doc=await documentFor(f.author,f.companyId,'Procedura sconti segreta',{access:[{kind:'person',user_id:f.reader.id}]});
 const context=await browser.newContext();const third=await context.newPage();
 try{
  await login(page,f.author);await login(third,f.third);await page.goto(`/stanze/${shared}`);await third.goto(`/stanze/${shared}`);
  await page.getByText('Documenti e visibilità',{exact:true}).click();
  await page.getByLabel('Cita un documento').selectOption(doc.id);
  await expect(page.getByText('Non tutti i membri possono vedere questo documento: il messaggio sarà visibile solo a chi può vederlo',{exact:true})).toBeVisible();
  await page.getByLabel('Messaggio',{exact:true}).fill('Citazione riservata solo a due.');await page.getByLabel('Ho letto l’avviso e voglio inviare.').check();await page.getByRole('button',{name:'Invia',exact:true}).click();
  await expect(page.getByText('Citazione riservata solo a due.',{exact:true})).toBeVisible();await expect(third.getByText('Citazione riservata solo a due.',{exact:true})).toHaveCount(0);
  if(!await page.getByLabel('Visibilità',{exact:true}).isVisible())await page.getByText('Documenti e visibilità',{exact:true}).click();
  await page.getByLabel('Visibilità',{exact:true}).selectOption(f.reader.id);await page.getByLabel('Messaggio',{exact:true}).fill('Nota privata cancellabile');await page.getByRole('button',{name:'Invia',exact:true}).click();
  const message=page.locator('.message').filter({hasText:'Nota privata cancellabile'});await expect(message.getByText('Messaggio privato, visibile solo ad autore e destinatario')).toBeVisible();
  await expect(third.getByText('Nota privata cancellabile',{exact:true})).toHaveCount(0);await message.getByRole('button',{name:'Cancella messaggio'}).click();await expect(page.getByText('Messaggio cancellato',{exact:true})).toBeVisible();
  await expect(page.getByText('Nota privata cancellabile',{exact:true})).toHaveCount(0);
  const stored=checked(await f.author.client.from('messages').select('id,body').eq('conversation_id',shared).not('deleted_at','is',null));expect(stored).toHaveLength(1);expect(stored[0]!.body).toBeNull();
 }finally{await context.close();}
});
