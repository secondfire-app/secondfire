import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@koala/db';
import { publicEnvironment, serviceKey } from './environment';
export function adminClient() {
  return createClient<Database>(publicEnvironment().NEXT_PUBLIC_SUPABASE_URL, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}
