import { NextResponse, type NextRequest } from 'next/server';
import { invitationCallbackSchema } from '@koala/core';
import { serverClient } from '@/lib/supabase';
import { publicEnvironment } from '@/lib/environment';
export async function GET(request: NextRequest) {
  const origin = publicEnvironment().APP_URL;
  const input = invitationCallbackSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!input.success) return NextResponse.redirect(new URL('/accesso?errore=invito', origin));
  const client = await serverClient(true);
  const { error } = await client.auth.verifyOtp({ type: input.data.type, token_hash: input.data.token_hash });
  const target = error ? '/accesso?errore=invito' : `/invito?id=${input.data.invitation}`;
  const response = NextResponse.redirect(new URL(target, origin));
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
