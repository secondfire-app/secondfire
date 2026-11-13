import { execFileSync } from 'node:child_process';
import { z } from 'zod';
import { supabaseCli } from './supabase-cli';

const loopbackUrl = z.url().refine(value => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname), 'È consentita solo la pila locale.');
// La CLI di Supabase 2 chiama la posta locale INBUCKET_URL, la CLI 3 MAILPIT_URL: si accettano entrambe.
const statusSchema = z
  .object({ API_URL: loopbackUrl, ANON_KEY: z.string().min(1), SERVICE_ROLE_KEY: z.string().min(1), DB_URL: loopbackUrl, INBUCKET_URL: loopbackUrl.optional(), MAILPIT_URL: loopbackUrl.optional() })
  .transform(({ INBUCKET_URL, MAILPIT_URL, ...rest }, context) => {
    const mailUrl = MAILPIT_URL ?? INBUCKET_URL;
    if (mailUrl === undefined) {
      context.addIssue({ code: 'custom', message: 'Manca l’indirizzo della posta locale nello stato di Supabase.' });
      return z.NEVER;
    }
    return { ...rest, mailUrl };
  });

export function localEnvironment(): Record<string, string> {
  const output = execFileSync(supabaseCli(), ['status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const status = statusSchema.parse(JSON.parse(output));
  return {
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    DATABASE_URL: status.DB_URL,
    MAILPIT_URL: status.mailUrl,
    APP_URL: 'http://127.0.0.1:3000',
  };
}
