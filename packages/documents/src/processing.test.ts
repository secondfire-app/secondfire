import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import type {DatabaseClient} from '@koala/db';
import {deterministicEmbeddings} from '@koala/models';
import {GENERIC_PROCESSING_FAILURE,safeReason} from './errors';
import {processDocumentVersion,uploadDocument} from './pipeline';
import {hash} from './processing';
// Client finti: verificano quali chiamate fa la pipeline e con quale client.
const COMPANY='11111111-1111-4111-8111-111111111111', VERSION='22222222-2222-4222-8222-222222222222', USER='33333333-3333-4333-8333-333333333333';
const SECRET_TEXT='Contenuto riservato inventato roverella';
type Result={data:unknown;error:unknown};
type Options=Partial<{actor:Result;claim:Result;signed:Result;upload:Result;finishError:unknown;removeError:unknown;served:Uint8Array|null}>;
const bytes=new TextEncoder().encode(SECRET_TEXT);
let served:Uint8Array|null=bytes;
function fake(options:Options={}) {
  const calls:{name:string;args:Record<string,unknown>}[]=[], removed:string[][]=[];
  const version={id:VERSION,document_id:'44444444-4444-4444-8444-444444444444',storage_path:`${COMPANY}/doc/${VERSION}`,content_hash:hash(bytes),byte_size:bytes.length,file_name:'nota.txt'};
  const single={single:async()=>({data:version,error:null})};
  const client={
    rpc:async(name:string,args:Record<string,unknown>)=>{calls.push({name,args});return name==='document_processing_actor'?options.actor??{data:USER,error:null}:{data:VERSION,error:null};},
    from:()=>({select:()=>({eq:()=>({eq:()=>single})})}),
    storage:{from:()=>({createSignedUrl:async()=>options.signed??{data:{signedUrl:'http://file.test/documento'},error:null},upload:async()=>options.upload??{data:{},error:null}})},
  };
  const writer={
    rpc:async(name:string,args:Record<string,unknown>)=>{calls.push({name,args});return name==='claim_document_processing'?options.claim??{data:'token',error:null}:{data:null,error:options.finishError??null};},
    storage:{from:()=>({remove:async(paths:string[])=>{removed.push(paths);return {data:[],error:options.removeError??null};}})},
  };
  served=options.served===undefined?bytes:options.served;
  return {services:{client:client as unknown as DatabaseClient,writer:writer as unknown as DatabaseClient,embeddings:deterministicEmbeddings()},calls,removed};
}
const finished=(calls:{name:string;args:Record<string,unknown>}[])=>calls.find(call=>call.name==='finish_document_processing')?.args;
let logged:ReturnType<typeof vi.spyOn>;
beforeEach(()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>served?new Response(Buffer.from(served)):new Response('',{status:404})));
  logged=vi.spyOn(console,'error').mockImplementation(()=>undefined);
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

it('caricamento: prima verifica con la persona, poi presa in carico del server e indice', async()=>{
  const {services,calls}=fake();
  const result=await uploadDocument(services,{companyId:COMPANY},{name:'nota.txt',bytes});
  expect(result.processing_status).toBe('ready');
  expect(calls.map(call=>call.name)).toEqual(['reserve_document_upload','document_processing_actor','claim_document_processing','heartbeat_document_processing','heartbeat_document_processing','finish_document_processing']);
  expect(calls[2]?.args).toMatchObject({actor:USER,retrying:false});
  expect(finished(calls)).toMatchObject({token:'token',failure:null});
});
it('nuovo tentativo predefinito e diritto mancante prima di ogni presa in carico', async()=>{
  const retry=fake();
  expect(await processDocumentVersion(retry.services,{companyId:COMPANY,versionId:VERSION})).toBe('ready');
  expect(retry.calls.find(call=>call.name==='claim_document_processing')?.args).toMatchObject({retrying:true});
  const denied=fake({actor:{data:null,error:{code:'42501'}}});
  await expect(processDocumentVersion(denied.services,{companyId:COMPANY,versionId:VERSION})).rejects.toMatchObject({code:'42501'});
  expect(denied.calls.map(call=>call.name)).toEqual(['document_processing_actor']);
  await expect(processDocumentVersion(denied.services,{companyId:COMPANY,versionId:VERSION,attempt:'altro'})).rejects.toBeInstanceOf(z.ZodError);
});
it('byte diversi dall’impronta: file rimosso e motivo leggibile', async()=>{
  const {services,calls,removed}=fake({served:new TextEncoder().encode('Contenuto sostituito inventato roverell')});
  expect(await processDocumentVersion(services,{companyId:COMPANY,versionId:VERSION})).toBe('failed');
  expect(removed).toEqual([[`${COMPANY}/doc/${VERSION}`]]);
  expect(String(finished(calls)?.failure)).toContain('non corrisponde');
});
it('file assente o non raggiungibile: versione fallita con messaggio chiaro', async()=>{
  for(const options of [{signed:{data:null,error:{message:'Object not found'}}},{served:null}] as Options[]){
    const {services,calls}=fake(options);
    expect(await processDocumentVersion(services,{companyId:COMPANY,versionId:VERSION})).toBe('failed');
    expect(String(finished(calls)?.failure)).toContain('non è disponibile');
  }
});
it('errore tecnico: motivo generico per la persona, registro senza testo del documento', async()=>{
  const {services,calls}=fake();
  const broken={...services,embeddings:{model:'deterministic-test' as const,async embed():Promise<number[][]>{throw new Error('Servizio fermo');}}};
  expect(await processDocumentVersion(broken,{companyId:COMPANY,versionId:VERSION})).toBe('failed');
  expect(finished(calls)?.failure).toBe(GENERIC_PROCESSING_FAILURE);
  expect(logged).toHaveBeenCalledWith('document_processing_failed',{versionId:VERSION,reason:'Error: Servizio fermo'});
  expect(JSON.stringify(logged.mock.calls)).not.toContain('roverella');
});
it('trasferimento non riuscito: file scartato, versione fallita, errore di pulizia registrato', async()=>{
  const {services,calls,removed}=fake({upload:{data:null,error:{message:'exists'}},removeError:{message:'Rimozione negata'}});
  expect((await uploadDocument(services,{companyId:COMPANY},{name:'nota.txt',bytes})).processing_status).toBe('failed');
  expect(removed).toHaveLength(1);
  expect(finished(calls)).toMatchObject({token:null,failure:'Caricamento del file non riuscito. Riprova più tardi.'});
  expect(logged).toHaveBeenCalledWith('document_file_cleanup_failed',{versionId:VERSION,reason:'Errore sconosciuto'});
});
it('un errore nel salvataggio dello stato non viene nascosto', async()=>{
  const {services}=fake({finishError:{code:'KD005'}});
  await expect(processDocumentVersion(services,{companyId:COMPANY,versionId:VERSION})).rejects.toMatchObject({code:'KD005'});
});
it('motivo tecnico sicuro anche per errori di schema e valori sconosciuti', ()=>{
  const schema=z.object({text:z.string()});
  const parsed=schema.safeParse({text:7});
  expect(parsed.success).toBe(false);
  if(!parsed.success) expect(safeReason(parsed.error)).toBe('ZodError: invalid_type@text');
  expect(safeReason('testo')).toBe('Errore sconosciuto');
});
