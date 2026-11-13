import {expect,it} from 'vitest';
import {openAIText} from '../../packages/models/src/index';
it.skipIf(process.env.RUN_MODEL_TEST!=='1')('collegamento reale compatibile OpenAI, separato dalle prove ordinarie',async()=>{
 const model=openAIText({baseUrl:process.env.MODEL_BASE_URL,apiKey:process.env.MODEL_API_KEY,standard:process.env.MODEL_STANDARD,advanced:process.env.MODEL_ADVANCED});
 const events=[];
 for await(const e of model.stream({level:'standard',maxTokens:32,messages:[{role:'system',content:'Rispondi in italiano, in una frase breve.'},{role:'user',content:'Saluta una persona immaginaria chiamata Ada.'}]},new AbortController().signal))events.push(e);
 expect(events.some(e=>e.type==='delta'&&e.text.length>0)).toBe(true);expect(events.at(-1)).toMatchObject({type:'complete'});
});
