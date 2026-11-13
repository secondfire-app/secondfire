import {expect,it,vi} from 'vitest';
import {openAIText} from './text';
import {deterministicText} from './deterministic-text';
import {ModelError,modelFailure,type TextRequest} from './text-contract';
const key='secret-test-key-never-exposed';
const config={baseUrl:'http://127.0.0.1:9000/v1',apiKey:key,standard:'requested-standard',advanced:'requested-advanced'};
const input:TextRequest={level:'standard',maxTokens:2048,messages:[{role:'system',content:'Istruzioni'},{role:'user',content:'<koala_data>\n{"documents":[{"document":"Listino","version":2,"position":"pagina 3","content":"Prezzo 42"}]}\n</koala_data>'}]};
const collect=async(model:ReturnType<typeof openAIText>,request=input,signal=new AbortController().signal)=>{const events=[];for await(const e of model.stream(request,signal))events.push(e);return events;};
function response(frames:unknown[],done=true){return new Response(frames.map(f=>`data: ${JSON.stringify(f)}\n\n`).join('')+(done?'data: [DONE]\n\n':''));}
const delta={model:'actual-routed-model',choices:[{index:0,delta:{content:'Risposta'}}]};
const finish={choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:12,completion_tokens:4}};
it('contratto streaming, livello richiesto, modello reale e consumi',async()=>{
 const fetcher=vi.fn<typeof fetch>().mockResolvedValue(response([delta,finish]));
 expect(await collect(openAIText(config,fetcher),{...input,level:'advanced'})).toEqual([{type:'metadata',model:'actual-routed-model',inputTokens:null,outputTokens:null},{type:'delta',text:'Risposta'},{type:'metadata',model:'actual-routed-model',inputTokens:12,outputTokens:4},{type:'complete',model:'actual-routed-model',inputTokens:12,outputTokens:4}]);
 const [url,options]=fetcher.mock.calls[0]!;expect(url).toBe('http://127.0.0.1:9000/v1/chat/completions');
 expect(JSON.parse(String(options?.body))).toMatchObject({model:'requested-advanced',stream:true,max_tokens:2048});
 expect(options?.headers).toMatchObject({Authorization:`Bearer ${key}`});expect(fetcher).toHaveBeenCalledTimes(1);
});
it('sostituto risponde dai documenti e riceve la richiesta ispezionabile',async()=>{
 const inspect=vi.fn();const events=await collect(deterministicText({inspect}));
 expect(events.filter(e=>e.type==='delta').map(e=>e.type==='delta'?e.text:'').join('')).toContain('Listino, versione 2, pagina 3');
 expect(inspect).toHaveBeenCalledWith(input);expect(events.at(-1)).toMatchObject({model:'deterministic-standard'});
 expect((await collect(deterministicText(),{...input,messages:[input.messages[0]!,{role:'user',content:'Senza documenti'}]}))[1]).toMatchObject({type:'delta'});
});
it.each(['provider','timeout','interrupted'] as const)('sostituto simula %s senza rete',async mode=>{
 await expect(collect(deterministicText({mode}))).rejects.toMatchObject({code:mode});
});
it('annullamento prima e durante il flusso',async()=>{
 const controller=new AbortController();controller.abort();await expect(collect(deterministicText(),input,controller.signal)).rejects.toMatchObject({code:'cancelled'});
 const during=new AbortController();setTimeout(()=>during.abort(),10);await expect(collect(deterministicText({delayMs:100}),input,during.signal)).rejects.toMatchObject({code:'cancelled'});
});
it.each([500,429])('errore HTTP %s senza corpo né chiave e senza tentativi',async status=>{
 const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response(key,{status}));
 await expect(collect(openAIText(config,fetcher))).rejects.toEqual(new ModelError('provider'));expect(fetcher).toHaveBeenCalledTimes(1);
});
it('errore di rete con segreto viene sostituito',async()=>{
 await expect(collect(openAIText(config,async()=>{throw new Error(key);}))).rejects.toEqual(new ModelError('provider'));
 expect(()=>openAIText({...config,baseUrl:key})).toThrow(new ModelError('invalid'));
 expect(modelFailure(new Error(key)).message).not.toContain(key);
 expect(modelFailure(new ModelError('timeout')).code).toBe('timeout');
 const c=new AbortController();c.abort();expect(modelFailure(new Error(key),c.signal).code).toBe('cancelled');
});
it('tempo scaduto e annullamento del collegamento HTTP',async()=>{
 const fetcher:typeof fetch=async(_url,options)=>new Promise((_resolve,reject)=>options?.signal?.addEventListener('abort',()=>reject(new Error(key)),{once:true}));
 await expect(collect(openAIText({...config,timeoutMs:10},fetcher))).rejects.toMatchObject({code:'timeout'});
 const c=new AbortController();setTimeout(()=>c.abort(),10);await expect(collect(openAIText(config,fetcher),input,c.signal)).rejects.toMatchObject({code:'cancelled'});
});
it.each([
 [[delta],false,'interrupted'],[[delta],true,'interrupted'],[[{choices:[]}],true,'interrupted'],
 [[delta,{choices:[{index:0,delta:{},finish_reason:'length'}]}],true,'interrupted'],
 [[{model:key,choices:[]}],true,'invalid'],[[{choices:[{index:0,delta:{content:'a'.repeat(18001)}}]}],true,'invalid'],
] as const)('flusso incompleto o non valido non si completa %#',async(frames,done,code)=>{
 await expect(collect(openAIText(config,async()=>response([...frames],done)))).rejects.toMatchObject({code});
});
it('consumi opzionali e frame spezzati fra byte',async()=>{
 const wire=': commento\n\ndata: '+JSON.stringify(delta)+'\n\ndata: '+JSON.stringify({choices:[{index:1,delta:{content:'Ignora'}},{index:0,delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n';
 const bytes=new TextEncoder().encode(wire),body=new ReadableStream({start(c){for(const byte of bytes)c.enqueue(new Uint8Array([byte]));c.close();}});
 expect((await collect(openAIText(config,async()=>new Response(body)))).at(-1)).toMatchObject({inputTokens:null,outputTokens:null});
});
it('JSON non valido, corpo mancante e frame smisurato sono errori sicuri',async()=>{
 for(const value of [new Response('data: segreto non JSON\n\n'),new Response(null),new Response('x'.repeat(100001))])await expect(collect(openAIText(config,async()=>value))).rejects.toBeInstanceOf(ModelError);
});
