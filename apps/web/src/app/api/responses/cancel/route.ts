import {z} from 'zod';
import {type NextRequest} from 'next/server';
import {serverClient} from '@/lib/supabase';
import {adminClient} from '@/lib/admin';
export async function POST(request:NextRequest){
 const origin=request.headers.get('origin');
 if(!origin||!URL.canParse(origin)||new URL(origin).host!==request.headers.get('host'))return new Response(null,{status:403});
 const input=z.object({executionId:z.uuid()}).strict().safeParse(await request.json().catch(()=>null));
 if(!input.success)return new Response(null,{status:400});
 const client=await serverClient(true),{data,error}=await client.auth.getUser();
 if(error||!data.user)return new Response(null,{status:401});
 const result=await adminClient().rpc('cancel_agent_execution',{target_execution:input.data.executionId,actor:data.user.id});
 return new Response(null,{status:result.error?500:204});
}
