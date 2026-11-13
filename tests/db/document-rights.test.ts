import {afterAll,beforeAll,expect,it} from 'vitest';
import {type DatabaseClient,documentPermissions,searchDocuments} from '../../packages/db/src/index';
import {deterministicEmbeddings} from '../../packages/models/src/index';
import {uploadDocument} from '../../packages/documents/src/index';
import {admin,checked,cleanup,company,person,sql} from '../helpers';
// Diritti che dipendono dall'azienda: chi ha caricato un documento li conserva solo
// finché resta nell'azienda, e una persona in due aziende ha diritti separati.
type Person=Awaited<ReturnType<typeof person>>;
let ownerA:Person,ownerB:Person,author:Person,companyA:string,companyB:string;
const users:string[]=[];
const model=deterministicEmbeddings();
const services=(p:Person)=>({client:p.client as DatabaseClient,writer:admin as DatabaseClient,embeddings:model});
const text=(value:string)=>new TextEncoder().encode(value);
async function search(p:Person,companyId:string,query:string){
  const [vector]=await model.embed([query]);
  return searchDocuments(p.client as DatabaseClient,{companyId,query,vector,model:model.model,agentId:null});
}
beforeAll(async()=>{
  [ownerA,ownerB,author]=await Promise.all(['rights-owner-a','rights-owner-b','rights-author'].map(async label=>{const p=await person(label);users.push(p.id);return p;})) as [Person,Person,Person];
  companyA=await company(ownerA.id,'Diritti Alfa');companyB=await company(ownerB.id,'Diritti Beta');
  for(const id of [companyA,companyB]) checked(await admin.from('memberships').insert({company_id:id,user_id:author.id,role:'member'}).select());
});
afterAll(async()=>{await cleanup([companyA,companyB],users);await sql.end();});

it('persona in due aziende: righe, file e ricerca seguono i diritti di ciascuna',async()=>{
  const visible=await uploadDocument(services(ownerA),{companyId:companyA,access:[{kind:'company'}]},{name:'Alfa.txt',bytes:text('Turni inventati del magazzino alfa')});
  const hidden=await uploadDocument(services(ownerB),{companyId:companyB},{name:'Beta.txt',bytes:text('Turni inventati del magazzino beta')});
  expect(checked(await author.client.from('document_versions').select('id').eq('id',visible.id))).toHaveLength(1);
  expect(checked(await author.client.from('document_versions').select('id').eq('id',hidden.id))).toEqual([]);
  expect(checked(await author.client.from('document_chunks').select('id').eq('version_id',hidden.id))).toEqual([]);
  expect((await author.client.storage.from('documents').createSignedUrl(visible.storage_path,60)).error).toBeNull();
  expect((await author.client.storage.from('documents').createSignedUrl(hidden.storage_path,60)).error).not.toBeNull();
  expect((await search(author,companyA,'turni magazzino')).map(row=>row.document_id)).toEqual([visible.document_id]);
  expect(await search(author,companyB,'turni magazzino')).toEqual([]);
  // Un documento di un'azienda non è leggibile chiedendolo con l'altra azienda.
  expect(await documentPermissions(author.client as DatabaseClient,{companyId:companyB,documentId:visible.document_id})).toEqual({read:false,write:false,manage:false});
  // Diritti diversi: in Beta il titolare concede la lettura, in Alfa resta la sola lettura aziendale.
  expect((await ownerB.client.rpc('set_document_access',{target_company:companyB,target_document:hidden.document_id,entries:[{kind:'person',user_id:author.id,access_level:'write'}]})).error).toBeNull();
  expect(await documentPermissions(author.client as DatabaseClient,{companyId:companyB,documentId:hidden.document_id})).toEqual({read:true,write:true,manage:false});
  expect(await documentPermissions(author.client as DatabaseClient,{companyId:companyA,documentId:visible.document_id})).toEqual({read:true,write:false,manage:false});
  expect((await search(author,companyB,'turni magazzino')).map(row=>row.document_id)).toEqual([hidden.document_id]);
});
it('chi esce e rientra non conserva i diritti di chi ha caricato',async()=>{
  const own=await uploadDocument(services(author),{companyId:companyA},{name:'Personale.txt',bytes:text('Appunti inventati personali')});
  expect(await documentPermissions(author.client as DatabaseClient,{companyId:companyA,documentId:own.document_id})).toEqual({read:true,write:true,manage:true});
  checked(await ownerA.client.from('memberships').delete().eq('company_id',companyA).eq('user_id',author.id).select());
  checked(await admin.from('memberships').insert({company_id:companyA,user_id:author.id,role:'member'}).select());
  expect(await documentPermissions(author.client as DatabaseClient,{companyId:companyA,documentId:own.document_id})).toEqual({read:false,write:false,manage:false});
  expect(checked(await author.client.from('document_versions').select('id').eq('document_id',own.document_id))).toEqual([]);
  expect((await author.client.storage.from('documents').createSignedUrl(own.storage_path,60)).error).not.toBeNull();
  expect((await author.client.rpc('set_document_access',{target_company:companyA,target_document:own.document_id,entries:[{kind:'company'}]})).error?.code).toBe('42501');
  expect((await author.client.rpc('set_document_status',{target_company:companyA,target_document:own.document_id,new_status:'archived'})).error?.code).toBe('42501');
  // Il titolare continua a gestire l'accesso e può restituire la lettura, non la gestione.
  expect((await ownerA.client.rpc('set_document_access',{target_company:companyA,target_document:own.document_id,entries:[{kind:'person',user_id:author.id}]})).error).toBeNull();
  expect(await documentPermissions(author.client as DatabaseClient,{companyId:companyA,documentId:own.document_id})).toEqual({read:true,write:false,manage:false});
});
