import { writeFileSync } from 'node:fs';
import { localEnvironment } from './local-config';
try {
  const values = localEnvironment();
  const content = Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n') + '\n';
  writeFileSync('apps/web/.env.local', content, { mode: 0o600 });
  console.log('Configurazione locale salvata in apps/web/.env.local (ignorata da git).');
} catch {
  console.error('Configurazione non riuscita. Avvia prima Supabase locale e verifica supabase status.');
  process.exitCode = 1;
}
