import { spawnSync } from 'node:child_process';
import { localEnvironment } from './local-config';
try {
  const [command, ...args] = process.argv.slice(2);
  if (!command) throw new Error('Comando mancante');
  const processEnvironment = { ...process.env };
  delete processEnvironment.NO_COLOR;
  const result = spawnSync(command, args, { stdio: 'inherit', env: { ...processEnvironment, ...localEnvironment(), NEXT_TELEMETRY_DISABLED: '1' } });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch {
  console.error('Comando locale non avviato. Verifica che Supabase sia attivo e il comando esista.');
  process.exitCode = 1;
}
