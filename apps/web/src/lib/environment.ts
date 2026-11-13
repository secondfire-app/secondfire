import 'server-only';
import { z } from 'zod';
const localUrl = z.url().refine(value => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname), 'Usare solo servizi locali.');
export function publicEnvironment() {
  return z.object({ NEXT_PUBLIC_SUPABASE_URL: localUrl, NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1), APP_URL: localUrl }).parse(process.env);
}
export function serviceKey() { return z.string().min(1).parse(process.env.SUPABASE_SERVICE_ROLE_KEY); }
