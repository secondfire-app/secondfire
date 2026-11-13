import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mergeEnvFile } from './env-file';
import { localEnvironment } from './local-config';
const ENV_FILE = 'apps/web/.env.local';
try {
  const values = localEnvironment();
  const existing = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : '';
  writeFileSync(ENV_FILE, mergeEnvFile(existing, values), { mode: 0o600 });
  chmodSync(ENV_FILE, 0o600);
  console.log('Configurazione locale aggiornata in apps/web/.env.local (ignorata da git). Le altre variabili sono state conservate.');
} catch (error) {
  const reason = error instanceof Error ? error.message.split('\n')[0] : 'errore sconosciuto';
  console.error(`Configurazione non riuscita. Avvia prima Supabase locale e verifica supabase status. Motivo: ${reason}`);
  process.exitCode = 1;
}
