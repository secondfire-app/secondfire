import { writeFileSync } from 'node:fs';
import { localEnvironment } from './local-config';
try {
  const values = localEnvironment();
  const content = Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n') + '\n';
  writeFileSync('apps/web/.env.local', content, { mode: 0o600 });
  console.log('Configurazione locale salvata in apps/web/.env.local (ignorata da git).');
} catch (error) {
  const reason = error instanceof Error ? error.message.split('\n')[0] : 'errore sconosciuto';
  console.error(`Configurazione non riuscita. Avvia prima Supabase locale e verifica supabase status. Motivo: ${reason}`);
  process.exitCode = 1;
}
