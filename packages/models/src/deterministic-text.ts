import {ModelError,textRequestSchema,type TextModel,type TextRequest} from './text-contract';
export type TestTextOptions=Readonly<{mode?:'normal'|'provider'|'timeout'|'interrupted';delayMs?:number;inspect?:(request:TextRequest)=>void}>;
// Solo per prove: legge i dati delimitati, cita il primo passaggio e non esegue istruzioni.
export function deterministicText(options:TestTextOptions={}):TextModel{
 return {async *stream(input,signal){
  const request=textRequestSchema.parse(input);options.inspect?.(structuredClone(request));
  if(options.mode==='provider'||options.mode==='timeout')throw new ModelError(options.mode);
  yield {type:'metadata' as const,model:`deterministic-${request.level}`,inputTokens:null,outputTokens:null};
  const raw=request.messages[1]!.content.split('<koala_data>\n')[1]?.split('\n</koala_data>')[0];
  const data=raw?JSON.parse(raw):{};
  const source=data.documents?.[0];
  const answer=source?`${source.content}\nFonte: ${source.document}, versione ${source.version}, ${source.position}.`:'Non trovo un passaggio pertinente nei documenti disponibili.';
  for(let index=0;index<answer.length;index+=24){
   if(signal.aborted)throw new ModelError('cancelled');
   if(options.delayMs)await new Promise<void>((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);reject(new ModelError('cancelled'));};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},options.delayMs);
    signal.addEventListener('abort',abort,{once:true});
   });
   yield {type:'delta' as const,text:answer.slice(index,index+24)};
   if(options.mode==='interrupted')throw new ModelError('interrupted');
  }
  yield {type:'complete' as const,model:`deterministic-${request.level}`,inputTokens:Math.ceil(JSON.stringify(request.messages).length/4),outputTokens:Math.ceil(answer.length/4)};
 }};
}
