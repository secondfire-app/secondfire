import { execFileSync } from 'node:child_process';
import { z } from 'zod';

const loopbackUrl = z.url().refine(value => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname), 'È consentita solo la pila locale.');
const statusSchema = z.object({ API_URL: loopbackUrl, ANON_KEY: z.string().min(1), SERVICE_ROLE_KEY: z.string().min(1), DB_URL: loopbackUrl, INBUCKET_URL: loopbackUrl });

export function localEnvironment(): Record<string, string> {
  const output = execFileSync('supabase', ['status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const status = statusSchema.parse(JSON.parse(output));
  return {
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    DATABASE_URL: status.DB_URL,
    MAILPIT_URL: status.INBUCKET_URL,
    APP_URL: 'http://127.0.0.1:3000',
  };
}
