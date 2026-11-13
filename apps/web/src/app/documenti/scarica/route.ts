import {NextRequest,NextResponse} from 'next/server';
import {downloadDocument} from '@koala/db';
import {requireUser} from '@/lib/session';
export async function GET(request:NextRequest) {
  const {client}=await requireUser();
  try {
    const url=await downloadDocument(client,{companyId:request.nextUrl.searchParams.get('azienda'),versionId:request.nextUrl.searchParams.get('versione')});
    return NextResponse.redirect(url,{headers:{'Cache-Control':'no-store'}});
  } catch {return new NextResponse('Non puoi scaricare questo documento.',{status:403,headers:{'Cache-Control':'no-store'}});}
}
