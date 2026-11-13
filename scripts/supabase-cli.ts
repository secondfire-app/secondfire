import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// La CLI di Supabase è fissata in package.json: gli script usano solo il binario del progetto,
// così un aggiornamento globale non cambia il comportamento dei comandi.
export function supabaseCli(): string {
  const binary = fileURLToPath(new URL('../node_modules/.bin/supabase', import.meta.url));
  if (!existsSync(binary)) throw new Error('CLI di Supabase del progetto assente: esegui pnpm install --frozen-lockfile.');
  return binary;
}
