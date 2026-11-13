import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
const secret = z.string().min(20).parse(process.env.SUPABASE_SERVICE_ROLE_KEY);
function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)]);
}
const assets = files('apps/web/.next/static');
if (assets.length === 0) throw new Error('Build assente: eseguire pnpm build.');
const secrets = [secret, process.env.MODEL_API_KEY].filter((value): value is string => Boolean(value));
const leaked = assets.some(path => secrets.some(value => readFileSync(path).includes(value)));
if (leaked) { console.error('Chiave del server trovata negli asset pubblici.'); process.exitCode = 1; }
else console.log(`Controllati ${assets.length} asset pubblici: nessuna chiave di servizio o dei modelli.`);
