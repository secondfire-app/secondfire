import {z} from 'zod';
import {ModelError,textConfigurationSchema,textRequestSchema,type TextModel} from './text-contract';
const chunkSchema=z.object({model:z.string().min(1).max(200).optional(),choices:z.array(z.object({index:z.number().int(),delta:z.object({content:z.string().nullable().optional()}),finish_reason:z.string().nullable().optional()})),usage:z.object({prompt_tokens:z.number().int().nonnegative(),completion_tokens:z.number().int().nonnegative()}).nullable().optional()});
// Contratto unico, senza SDK con tentativi impliciti. Nessun testo del fornitore negli errori.
export function openAIText(configuration:unknown,request:typeof fetch=fetch):TextModel{
 const parsed=textConfigurationSchema.safeParse(configuration);
 if(!parsed.success)throw new ModelError('invalid');
 const config=parsed.data;
 return {async *stream(input,external){
  const data=textRequestSchema.parse(input),timeout=AbortSignal.timeout(config.timeoutMs),signal=AbortSignal.any([external,timeout]);
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  try{
   const response=await request(`${config.baseUrl.replace(/\/$/,'')}/chat/completions`,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.apiKey}`},body:JSON.stringify({model:config[data.level],messages:data.messages,max_tokens:data.maxTokens,stream:true,stream_options:{include_usage:true}}),signal});
   if(!response.ok||!response.body)throw new ModelError('provider');
   reader=response.body.getReader();const decoder=new TextDecoder();let buffer='',model='',done=false,stopped=false,length=0,inputTokens:number|null=null,outputTokens:number|null=null;
   while(!done){
    const next=await reader.read();if(next.done)break;
    buffer=(buffer+decoder.decode(next.value,{stream:true})).replace(/\r\n/g,'\n');
    if(buffer.length>100000)throw new ModelError('invalid');
    let boundary:number;
    while((boundary=buffer.indexOf('\n\n'))>=0){
     const frame=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);
     const payload=frame.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim()).join('\n');
     if(!payload)continue;
     if(payload==='[DONE]'){done=true;break;}
     const chunk=chunkSchema.parse(JSON.parse(payload));
     if(chunk.model){if(chunk.model.includes(config.apiKey))throw new ModelError('invalid');model=chunk.model;}
     if(chunk.usage){inputTokens=chunk.usage.prompt_tokens;outputTokens=chunk.usage.completion_tokens;}
     if(model&&(chunk.model||chunk.usage))yield {type:'metadata' as const,model,inputTokens,outputTokens};
     for(const choice of chunk.choices){
      if(choice.index!==0)continue;
      if(choice.delta.content){length+=choice.delta.content.length;if(length>18000||stopped)throw new ModelError('invalid');yield {type:'delta' as const,text:choice.delta.content};}
      if(choice.finish_reason){if(choice.finish_reason!=='stop')throw new ModelError('interrupted');stopped=true;}
     }
    }
   }
   if(!done||!stopped||!model||!length)throw new ModelError('interrupted');
   yield {type:'complete' as const,model,inputTokens,outputTokens};
  }catch(error){
   if(external.aborted)throw new ModelError('cancelled');
   if(timeout.aborted)throw new ModelError('timeout');
   throw error instanceof ModelError?error:new ModelError('provider');
  }finally{await reader?.cancel().catch(()=>undefined);reader?.releaseLock();}
 }};
}
