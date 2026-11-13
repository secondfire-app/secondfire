import { mkdirSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentError } from './errors';

// mkdir è atomico fra processi: il limite vale anche con più processi Next sul server.
// Dopo un arresto forzato un posto può restare occupato: si fallisce in modo chiuso.
// Rimuovere i posti residui solo a server fermo e senza processi PDF attivi.
export function acquirePdfSlot(): () => void {
  const root = join(tmpdir(), `koala-manager-pdf-${process.getuid?.() ?? 'server'}`);
  mkdirSync(root, {recursive: true, mode: 0o700});
  for (let index = 0; index < 2; index++) {
    const slot = join(root, String(index));
    try {
      mkdirSync(slot, {mode: 0o700});
      return () => rmdirSync(slot);
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
    }
  }
  throw new DocumentError('Sono già in lettura due PDF. Attendi qualche secondo e riprova.');
}
