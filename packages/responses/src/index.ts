import {z} from 'zod';
import {calledAgents,composeResponse,responseInputSchema,responseSourceSchema,responseHistorySchema,RESPONSE_MAX_OUTPUT,RESPONSE_MAX_PROMPT_BYTES,RESPONSE_RESERVATION,SUSPICIOUS_PASSAGE_NOTICE} from '@koala/core';
import {checked,type DatabaseClient} from '@koala/db';
import {ModelError,modelFailure,type Embeddings,type TextModel,type TextEvent} from '@koala/models';
export type ResponseServices=Readonly<{client:DatabaseClient;writer:DatabaseClient;actor:string;embeddings:Embeddings;model:()=>TextModel;initialLimit:number}>;
export type ResponseEvent=Readonly<{type:'started';id:string;name:string}|{type:'ready';private:boolean}|{type:'delta';text:string}|{type:'done';responseId:string|null}|{type:'error';message:string}|{type:'busy'}>;
const startedSchema=z.object({state:z.literal('started'),id:z.uuid(),versionId:z.uuid(),instructions:z.string(),level:z.enum(['standard','advanced']),kind:z.enum(['room','personal']),publicQuestion:z.boolean(),agentName:z.string()});
const startResultSchema=z.union([startedSchema,z.object({state:z.enum(['existing','busy','refused']),reason:z.string().optional()})]);
const endSchema=z.object({outcome:z.string(),responseId:z.uuid().nullable(),reason:z.string().nullable()});
export async function* respond(services:ResponseServices,input:unknown,signal:AbortSignal):AsyncGenerator<ResponseEvent>{
 const data=responseInputSchema.parse(input);
 const question=checked(await services.client.from('messages').select('body,author_id,author_type,conversation_id,called_agent_ids,called_agent_names').eq('company_id',data.companyId).eq('id',data.questionId).single());
 if(question.author_id!==services.actor||question.author_type!=='person'||!question.body)throw new ModelError('invalid');
 const conversation=checked(await services.client.from('conversations').select('kind').eq('company_id',data.companyId).eq('id',question.conversation_id).single());
 if(conversation.kind==='room'&&!calledAgents(question.body,question.called_agent_ids.map((id,index)=>({id,name:question.called_agent_names[index]??'',role:''}))).includes(data.agentId))throw new ModelError('invalid');
 const start=startResultSchema.parse(checked(await services.writer.rpc('begin_agent_execution',{target_company:data.companyId,target_question:data.questionId,target_agent:data.agentId,actor:services.actor,reservation:RESPONSE_RESERVATION,initial_limit:services.initialLimit,retrying:data.retry})));
 if(start.state!=='started'){
  if(start.state==='refused')yield {type:'error',message:start.reason??'Risposta non disponibile.'};
  else if(start.state==='busy')yield {type:'busy'};
  else yield {type:'done',responseId:null};
  return;
 }
 const execution=startedSchema.parse(start);
 yield {type:'started',id:execution.id,name:execution.agentName};
 let completion:Exclude<TextEvent,{type:'delta'}>|undefined;let completed=false;
 try{
  if(signal.aborted)throw new ModelError('cancelled');
  const query=question.body.slice(0,500),vectors=await services.embeddings.embed([query]);
  const search=async(shared:boolean)=>z.array(responseSourceSchema).parse(checked(await services.client.rpc('search_response_documents',{target_execution:execution.id,query_text:query,query_embedding:JSON.stringify(vectors[0]),query_model:services.embeddings.model,shared})));
  const [common,personal]=await Promise.all([search(true),search(false)]);
  const hidden=personal.some(source=>!common.some(allowed=>allowed.chunk_id===source.chunk_id));
  const privateResponse=execution.kind==='personal'||!execution.publicQuestion||hidden;
  const selected=privateResponse?personal:common;
  const history=responseHistorySchema.parse(checked(await services.client.rpc('response_history',{target_execution:execution.id,shared:!privateResponse})));
  const included=selected.filter(s=>!s.suspicious),excluded=selected.filter(s=>s.suspicious);
  const messages=composeResponse(execution.instructions,question.body,history,included);
  if(new TextEncoder().encode(JSON.stringify(messages)).length>RESPONSE_MAX_PROMPT_BYTES)throw new ModelError('context');
  // La creazione del collegamento avviene prima di segnare la chiamata come partita.
  const model=services.model();
  const prepared=await services.writer.rpc('prepare_agent_execution',{target_execution:execution.id,used_chunks:included.map(s=>s.chunk_id),excluded_chunks:excluded.map(s=>s.chunk_id),history_messages:history.map(m=>m.id),private_response:privateResponse,public_notice:execution.kind==='room'&&execution.publicQuestion&&hidden});
  if(prepared.error)throw new ModelError('unavailable');
  yield {type:'ready',private:privateResponse};
  let answer='';
  for await(const event of model.stream({level:execution.level,messages,maxTokens:RESPONSE_MAX_OUTPUT},signal)){
   if(signal.aborted)throw new ModelError('cancelled');
   const valid=checked(await services.writer.rpc('check_agent_execution',{target_execution:execution.id}));
   if(valid!=='ready')throw new ModelError(valid==='cancelled'?'cancelled':'unavailable');
   if(event.type!=='delta'){completion=event;if(event.type==='complete')completed=true;continue;}
   answer+=event.text;if(answer.length>18000)throw new ModelError('invalid');
   yield {type:'delta',text:event.text};
  }
  if(!completed||!completion||!answer.trim())throw new ModelError('interrupted');
  if(excluded.length){const note=`\n\n${SUSPICIOUS_PASSAGE_NOTICE}`;answer+=note;yield {type:'delta',text:note};}
  const end=endSchema.parse(checked(await services.writer.rpc('finish_agent_execution',{target_execution:execution.id,final_outcome:'completed',answer,model_name:completion.model,prompt_tokens:completion.inputTokens!,completion_tokens:completion.outputTokens!,readable_reason:null!})));
  if(end.outcome!=='completed'){yield {type:'error',message:end.reason??'Risposta non disponibile. Riprova.'};return;}
  yield {type:'done',responseId:end.responseId};
 }catch(error){
  const failure=modelFailure(error,signal);
  // Nessuna richiesta completa, fonte, risposta del fornitore o credenziale nei registri.
  console.error('agent_response_failed',{executionId:execution.id,code:failure.code});
  const end=await services.writer.rpc('finish_agent_execution',{target_execution:execution.id,final_outcome:failure.code==='cancelled'?'cancelled':'failed',answer:null!,model_name:completion?.model??null!,prompt_tokens:completion?.inputTokens??null!,completion_tokens:completion?.outputTokens??null!,readable_reason:failure.message});
  if(end.error)console.error('agent_execution_save_failed',{executionId:execution.id,code:'persistence'});
  const saved=end.error?null:endSchema.safeParse(end.data);
  yield {type:'error',message:saved?.success?saved.data.reason??failure.message:failure.message};
 }
}
