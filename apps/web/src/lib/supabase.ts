import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@koala/db';
import { publicEnvironment } from './environment';
export async function serverClient(writable = false) {
  const environment = publicEnvironment();
  const cookieStore = await cookies();
  return createServerClient<Database>(environment.NEXT_PUBLIC_SUPABASE_URL, environment.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: false, path: '/' },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: values => {
        // Nei Server Component i cookie sono di sola lettura: il proxy li rinnova prima del rendering.
        if (writable) for (const { name, value, options } of values) cookieStore.set(name, value, options);
      },
    },
  });
}
