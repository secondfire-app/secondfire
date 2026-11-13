import {createHash} from 'node:crypto';
import {afterAll,beforeAll,expect,it} from 'vitest';
import {type DatabaseClient} from '../../packages/db/src/index';
import {deterministicEmbeddings} from '../../packages/models/src/index';
import {processDocumentVersion,uploadDocument} from '../../packages/documents/src/index';
import {admin,checked,cleanup,company,person,sql} from '../helpers';
import {samplePdf} from '../pdf';
// Caricamenti: nessun indizio sui documenti non leggibili, nuovi tentativi possibili,
// presa in carico solo dal server, limiti di abuso e PDF in un processo separato.
type Person=Awaited<ReturnType<typeof person>>;
let owner:Person,author:Person,stranger:Person,companyId:string;
const users:string[]=[];
const model=deterministicEmbeddings();
const broken={model:model.model,async embed():Promise<number[][]>{throw new Error('Guasto simulato');}};
const services=(p:Person,embeddings=model)=>({client:p.client as DatabaseClient,writer:admin as DatabaseClient,embeddings});
const text=(value:string)=>new TextEncoder().encode(value);
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
beforeAll(async()=>{
  [owner,author,stranger]=await Promise.all(['up-owner','up-author','up-stranger'].map(async label=>{const p=await person(label);users.push(p.id);return p;})) as [Person,Person,Person];
  companyId=await company(owner.id,'Caricamenti Fantasia');
  checked(await admin.from('memberships').insert([author,stranger].map(p=>({company_id:companyId,user_id:p.id,role:'member'}))).select());
});
afterAll(async()=>{await cleanup([companyId],users);await sql.end();});
async function reserve(p:Person,bytes:Uint8Array,name='Riservato.txt',documentId:string|null=null,expected=0){
  const mediaType=name.endsWith('.pdf')?'application/pdf':'text/plain';
  const id=checked(await p.client.rpc('reserve_document_upload',{target_company:companyId,target_document:documentId as unknown as string,file_name:name,media_type:mediaType,byte_size:bytes.length,content_hash:hash(bytes),entries:[],expected_version:expected}));
  return checked(await p.client.from('document_versions').select('*').eq('id',id).single());
}
const objects=async(path:string)=>(await sql`select count(*)::int as count from storage.objects where bucket_id='documents' and name=${path}`)[0]?.count;

it('contenuto identico in un documento non leggibile non blocca e non cambia messaggio',async()=>{
  const bytes=text('Listino inventato riservato roverella');
  const hidden=await uploadDocument(services(author),{companyId},{name:'Listino.txt',bytes});
  expect(hidden.processing_status).toBe('ready');
  const mine=await uploadDocument(services(stranger),{companyId},{name:'Listino mio.txt',bytes});
  expect(mine.processing_status).toBe('ready');
  expect(mine.document_id).not.toBe(hidden.document_id);
  // Chi può leggere il primo documento riceve l'avviso del doppione.
  await expect(uploadDocument(services(author),{companyId},{name:'Copia.txt',bytes})).rejects.toMatchObject({code:'KD003'});
});
it('una versione fallita non conta come doppione e si ricarica',async()=>{
  const bytes=text('Procedura inventata che fallisce la prima volta');
  const failed=await uploadDocument(services(author,broken),{companyId},{name:'Procedura.txt',bytes});
  expect(failed.processing_status).toBe('failed');
  const again=await uploadDocument(services(author),{companyId,documentId:failed.document_id,expectedVersion:1},{name:'Procedura.txt',bytes});
  expect(again).toMatchObject({processing_status:'ready',version_number:2});
});
it('un file mai arrivato nello Storage non blocca il nuovo caricamento',async()=>{
  const bytes=text('Contenuto inventato mai trasferito');
  const orphan=await reserve(author,bytes);
  expect(await objects(orphan.storage_path)).toBe(0);
  expect((await uploadDocument(services(author),{companyId},{name:'Ritentato.txt',bytes})).processing_status).toBe('ready');
});
it('due nuove versioni concorrenti: una riesce, l’altra riceve il conflitto di versione',async()=>{
  const base=await uploadDocument(services(author),{companyId},{name:'Concorrenza.txt',bytes:text('Base inventata della concorrenza')});
  const results=await Promise.allSettled(['prima','seconda'].map(label=>uploadDocument(services(author),{companyId,documentId:base.document_id,expectedVersion:1},{name:'Concorrenza.txt',bytes:text(`Versione ${label} inventata`)})));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(results.find(r=>r.status==='rejected')).toMatchObject({reason:{code:'KD002'}});
});
it('la presa in carico non è chiamabile dai client',async()=>{
  const version=await reserve(author,text('Presa in carico vietata al client'));
  for(const args of [{target_company:companyId,target_version:version.id},{target_company:companyId,target_version:version.id,actor:author.id,retrying:false}]){
    const {error}=await author.client.rpc('claim_document_processing' as never,args as never);
    expect(error).not.toBeNull();
  }
  expect((await author.client.rpc('claim_document_processing' as never,{target_company:companyId,target_version:version.id,actor:author.id,retrying:false} as never)).error?.code).toBe('42501');
  expect(checked(await author.client.from('document_versions').select('processing_status').eq('id',version.id).single()).processing_status).toBe('pending');
});
it('chi può aggiornare non prende in carico il caricamento in corso di un altro',async()=>{
  const base=await uploadDocument(services(author),{companyId,access:[{kind:'person',user_id:stranger.id,access_level:'write'}]},{name:'Condiviso.txt',bytes:text('Base condivisa inventata')});
  const pending=await reserve(author,text('Seconda versione in corso'),'Condiviso.txt',base.document_id,1);
  await expect(processDocumentVersion(services(stranger),{companyId,versionId:pending.id,attempt:'upload'})).rejects.toMatchObject({code:'42501'});
  await expect(processDocumentVersion(services(stranger),{companyId,versionId:pending.id})).rejects.toMatchObject({code:'KD005'});
  expect(checked(await author.client.from('document_versions').select('processing_status').eq('id',pending.id).single()).processing_status).toBe('pending');
});
it('un’elaborazione ferma da oltre 10 minuti torna riprovabile',async()=>{
  const bytes=text('Elaborazione interrotta inventata');
  const version=await reserve(author,bytes);
  checked(await author.client.storage.from('documents').upload(version.storage_path,bytes,{contentType:'text/plain'}));
  await sql`select private.claim_document_processing(${companyId},${version.id},${author.id},false)`;
  await expect(processDocumentVersion(services(author),{companyId,versionId:version.id})).rejects.toMatchObject({code:'KD005'});
  await sql`update public.document_versions set processing_claimed_at=now()-interval '11 minutes' where id=${version.id}`;
  expect(await processDocumentVersion(services(author),{companyId,versionId:version.id})).toBe('ready');
});
it('byte diversi dall’impronta riservata: versione fallita e file rimosso',async()=>{
  const version=await reserve(author,text('Contenuto dichiarato inventato'));
  checked(await author.client.storage.from('documents').upload(version.storage_path,text('Contenuto sostituito inventat'),{contentType:'text/plain'}));
  expect(await processDocumentVersion(services(author),{companyId,versionId:version.id,attempt:'upload'})).toBe('failed');
  expect(checked(await author.client.from('document_versions').select('failure_reason').eq('id',version.id).single()).failure_reason).toContain('non corrisponde');
  expect(await objects(version.storage_path)).toBe(0);
});
it('PDF oltre il limite di pagine: caricamento rifiutato, versione esistente fallita con messaggio',async()=>{
  const pages=samplePdf(Array.from({length:501},(_,index)=>`Pagina ${index+1}`));
  await expect(uploadDocument(services(author),{companyId},{name:'Lungo.pdf',bytes:pages})).rejects.toThrow('500 pagine');
  const version=await reserve(author,pages,'Lungo.pdf');
  checked(await author.client.storage.from('documents').upload(version.storage_path,pages,{contentType:'application/pdf'}));
  expect(await processDocumentVersion(services(author),{companyId,versionId:version.id,attempt:'upload'})).toBe('failed');
  expect(checked(await author.client.from('document_versions').select('failure_reason').eq('id',version.id).single()).failure_reason).toContain('500 pagine');
});
it('al massimo 20 versioni in attesa o fallite per persona',async()=>{
  const busy=await person('up-busy');users.push(busy.id);
  checked(await admin.from('memberships').insert({company_id:companyId,user_id:busy.id,role:'member'}).select());
  for(let index=0;index<20;index++) await reserve(busy,text(`Prenotazione inventata ${index}`));
  await expect(reserve(busy,text('Prenotazione di troppo'))).rejects.toMatchObject({code:'KD006'});
  await expect(uploadDocument(services(busy),{companyId},{name:'Altro.txt',bytes:text('Caricamento bloccato inventato')})).rejects.toMatchObject({code:'KD006'});
  // Le altre persone non sono toccate dal limite.
  expect((await uploadDocument(services(stranger),{companyId},{name:'Libero.txt',bytes:text('Caricamento libero inventato')})).processing_status).toBe('ready');
});

it('un non membro viene rifiutato prima di estrarre un PDF non valido',async()=>{
  const outsider=await person('pdf-outsider');users.push(outsider.id);
  await expect(uploadDocument(services(outsider),{companyId},{name:'Non valido.pdf',bytes:text('%PDF-nonvalido')})).rejects.toMatchObject({code:'42501'});
});
it('il limite viene rifiutato prima di estrarre un PDF non valido',async()=>{
  const busy=await person('pdf-quota');users.push(busy.id);
  checked(await admin.from('memberships').insert({company_id:companyId,user_id:busy.id,role:'member'}).select());
  for(let i=0;i<20;i++) await reserve(busy,text(`Quota PDF ${i}`));
  await expect(uploadDocument(services(busy),{companyId},{name:'Non valido.pdf',bytes:text('%PDF-nonvalido')})).rejects.toMatchObject({code:'KD006'});
});
it('la presa in carico del servizio ricontrolla il diritto di scrittura',async()=>{
  const version=await reserve(author,text('Richiesta per persona senza diritto'));
  await sql`update public.document_versions set processing_status='failed',failure_reason='Guasto' where id=${version.id}`;
  expect((await admin.rpc('claim_document_processing',{target_company:companyId,target_version:version.id,actor:stranger.id,retrying:true})).error?.code).toBe('42501');
});
it('il rinnovo della presa in carico impedisce di riprovare un lavoro ancora vivo',async()=>{
  const version=await reserve(author,text('Lavoro vivo inventato'));
  const token=checked(await admin.rpc('claim_document_processing',{target_company:companyId,target_version:version.id,actor:author.id,retrying:false}));
  await sql`update public.document_versions set processing_claimed_at=now()-interval '11 minutes' where id=${version.id}`;
  expect((await admin.rpc('heartbeat_document_processing',{target_company:companyId,target_version:version.id,token})).error).toBeNull();
  expect((await admin.rpc('claim_document_processing',{target_company:companyId,target_version:version.id,actor:author.id,retrying:true})).error?.code).toBe('KD005');
});
it('accessi verso reparto o persona di un’altra azienda rifiutati prima del PDF',async()=>{
  const other=await person('pdf-other');users.push(other.id);
  const otherCompany=await company(other.id,'PDF altra azienda');
  try {
    const department=checked(await other.client.from('departments').insert({company_id:otherCompany,name:'Altro reparto'}).select().single());
    for(const access of [[{kind:'person',user_id:other.id}],[{kind:'department',department_id:department.id}]])
      await expect(uploadDocument(services(author),{companyId,access},{name:'Non valido.pdf',bytes:text('%PDF-nonvalido')})).rejects.toMatchObject({code:'KD001'});
  } finally {await cleanup([otherCompany],[]);}
});

it('caricamenti PDF paralleli oltre il tetto falliscono con un messaggio chiaro',async()=>{
  const outcomes=await Promise.allSettled(Array.from({length:5},(_,index)=>uploadDocument(services(stranger),{companyId},{name:`Parallelo ${index}.pdf`,bytes:samplePdf(Array.from({length:150},(_,page)=>`PDF ${index} pagina inventata ${page}`))})));
  const rejected=outcomes.filter(result=>result.status==='rejected');
  expect(rejected.length).toBeGreaterThan(0);
  for(const result of rejected)expect(result.reason.message).toContain('due PDF');
  expect(outcomes.filter(result=>result.status==='fulfilled').length).toBeGreaterThan(0);
});
