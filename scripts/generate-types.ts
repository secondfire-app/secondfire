import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { supabaseCli } from './supabase-cli';
try {
  const output = execFileSync(supabaseCli(), ['gen', 'types', 'typescript', '--local'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const normalized = output.split('\n').map(line => line.trimEnd()).join('\n').trim() + '\n';
  writeFileSync('packages/db/src/database.types.ts', normalized);
  console.log('Tipi rigenerati dal database locale.');
} catch {
  console.error('Generazione non riuscita. I tipi precedenti restano invariati. Verifica Supabase locale.');
  process.exitCode = 1;
}
