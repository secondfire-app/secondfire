import {z} from 'zod';
export const textRequestSchema=z.object({
 level:z.enum(['standard','advanced']),
 messages:z.array(z.object({role:z.enum(['system','user']),content:z.string().min(1)}).strict()).length(2),
 maxTokens:z.number().int().min(1).max(2048),
}).strict();
export type TextRequest=z.infer<typeof textRequestSchema>;
export type TextEvent=Readonly<{type:'delta';text:string}|{type:'complete'|'metadata';model:string;inputTokens:number|null;outputTokens:number|null}>;
export interface TextModel { stream(input:TextRequest,signal:AbortSignal):AsyncIterable<TextEvent> }
export type ModelFailureCode='provider'|'timeout'|'interrupted'|'cancelled'|'invalid'|'context'|'unavailable';
const messages:Record<ModelFailureCode,string>={unavailable:'La conversazione, l’agente o gli accessi sono cambiati. Riprova.',context:'La richiesta contiene troppo testo. Accorcia la domanda o chiedi a chi gestisce l’agente.',provider:'Il servizio delle risposte non è disponibile. Riprova.',timeout:'La risposta ha impiegato troppo tempo. Riprova.',interrupted:'La risposta si è interrotta. Riprova.',cancelled:'Risposta fermata.',invalid:'Il servizio ha inviato una risposta non valida. Riprova.'};
export class ModelError extends Error {
 constructor(readonly code:ModelFailureCode){super(messages[code]);this.name='ModelError';}
}
export function modelFailure(error:unknown,signal?:AbortSignal):ModelError{
 if(signal?.aborted)return new ModelError('cancelled');
 return error instanceof ModelError?error:new ModelError('provider');
}
export const textConfigurationSchema=z.object({baseUrl:z.url(),apiKey:z.string().min(1),standard:z.string().min(1).max(200),advanced:z.string().min(1).max(200),timeoutMs:z.number().int().positive().max(120000).default(60000)});
