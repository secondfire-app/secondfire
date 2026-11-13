import {NextResponse} from 'next/server';
import {serverClient} from '@/lib/supabase';
export async function GET(){
 const client=await serverClient(true);const {data:user,error}=await client.auth.getUser();
 if(error||!user.user)return NextResponse.json({error:'Accesso richiesto.'},{status:401});
 const {data}=await client.auth.getSession();
 if(!data.session)return NextResponse.json({error:'Accesso richiesto.'},{status:401});
 return NextResponse.json({token:data.session.access_token,userId:user.user.id},{headers:{'Cache-Control':'private, no-store'}});
}
