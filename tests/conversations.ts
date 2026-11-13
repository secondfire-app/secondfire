import {type DatabaseClient,createAgent,createAgentDraft,agentWorkshop,saveAgentDraft,releaseAgentVersion} from '../packages/db/src/index';
import {deterministicEmbeddings} from '../packages/models/src/index';
import {uploadDocument} from '../packages/documents/src/index';
import {admin,checked,company,person} from './helpers';
export type Person=Awaited<ReturnType<typeof person>>;
export async function conversationFixture(){
 const people=await Promise.all(['room-owner','room-admin','room-author','room-reader','room-third','room-outsider'].map(person));
 const [owner,manager,author,reader,third,outsider]=people as [Person,Person,Person,Person,Person,Person];
 const companyId=await company(owner.id,'Stanze Fantasia');
 for(const p of [manager,author,reader,third])checked(await admin.from('memberships').insert({company_id:companyId,user_id:p.id,role:p===manager?'admin':'member'}).select());
 const otherCompany=await company(outsider.id,'Altra azienda stanze');
 checked(await admin.from('memberships').insert({company_id:otherCompany,user_id:owner.id,role:'member'}).select());
 return {people,owner,manager,author,reader,third,outsider,companyId,otherCompany};
}
export async function publishedAgent(owner:Person,companyId:string){
 const client=owner.client as DatabaseClient;
 const id=await createAgent(client,{companyId,name:'Paolo Fantasia',role:'Commerciale',description:''});
 const versionId=await createAgentDraft(client,{companyId,agentId:id});
 await saveAgentDraft(client,{companyId,agentId:id,versionId,instructions:'Istruzioni inventate per le prove.',modelLevel:'standard',changeNote:''});
 const workshop=await agentWorkshop(client,{companyId,agentId:id});
 await releaseAgentVersion(client,{companyId,agentId:id,versionId,fingerprint:workshop.fingerprint},false);
 return id;
}
export async function documentFor(p:Person,companyId:string,body:string,options:{conversationId?:string;access?:unknown[]}={}){
 return uploadDocument({client:p.client as DatabaseClient,writer:admin as DatabaseClient,embeddings:deterministicEmbeddings()},
  {companyId,...options},{name:`${body.slice(0,50)}.txt`,bytes:new TextEncoder().encode(body)});
}
export const room=(p:Person,companyId:string,people:string[]=[])=>p.client.rpc('create_conversation',{target_company:companyId,conversation_kind:'room',conversation_title:'Stanza riservata fantasia',people,chosen_agent:null}).then(checked);
export const chat=(p:Person,companyId:string)=>p.client.rpc('create_conversation',{target_company:companyId,conversation_kind:'personal',conversation_title:'Chat segreta fantasia',people:[],chosen_agent:null}).then(checked);
export const post=(p:Person,companyId:string,conversationId:string,body='Messaggio inventato',extra:Record<string,unknown>={})=>p.client.rpc('post_message',{target_company:companyId,target_conversation:conversationId,message_body:body,private_recipient:null,reply_to:null,called_agents:[],sources:[],...extra});
export const member=(p:Person,companyId:string,conversationId:string,userId:string,adding:boolean)=>p.client.rpc('change_conversation_member',{target_company:companyId,target_conversation:conversationId,person:userId,adding});
