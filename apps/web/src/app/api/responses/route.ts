import {type NextRequest} from 'next/server';
import {responseInputSchema} from '@koala/core';
import {respond} from '@koala/responses';
import {serverClient} from '@/lib/supabase';
import {adminClient} from '@/lib/admin';
import {documentEmbeddings} from '@/lib/documents';
import {initialTokenLimit,responseModel} from '@/lib/responses';
export const runtime='nodejs';
export const maxDuration=120;
export async function POST(request:NextRequest){
 const origin=request.headers.get('origin');
 if(!origin||!URL.canParse(origin)||new URL(origin).host!==request.headers.get('host'))return new Response(null,{status:403});
 const input=responseInputSchema.safeParse(await request.json().catch(()=>null));
 if(!input.success)return new Response('Richiesta non valida.',{status:400});
 const client=await serverClient(true),{data,error}=await client.auth.getUser();
 if(error||!data.user)return new Response('Accedi per continuare.',{status:401});
 const cancelled=new AbortController(),signal=AbortSignal.any([request.signal,cancelled.signal]);
 const stream=new ReadableStream({async start(controller){
  const send=(event:unknown)=>{if(!signal.aborted)controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`));};
  try{
   for await(const event of respond({client,writer:adminClient(),actor:data.user!.id,embeddings:documentEmbeddings(),model:responseModel,initialLimit:initialTokenLimit()},input.data,signal))send(event);
  }catch{console.error('agent_response_request_failed',{code:'request'});send({type:'error',message:'Risposta non disponibile. Riprova.'});}
  finally{if(!cancelled.signal.aborted)controller.close();}
 },cancel(){cancelled.abort();}});
 return new Response(stream,{headers:{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
