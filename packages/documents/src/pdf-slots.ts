import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { DocumentError } from './errors';
import { DEFAULT_DOCUMENT_LIMITS } from './limits';

const SLOT_COUNT = 2;
// Margine oltre il tempo massimo di estrazione prima di considerare abbandonato un posto.
export const PDF_SLOT_MARGIN_MS = 30_000;
const ownerSchema = z.object({pid: z.number().int().positive(), startedAt: z.number().int().nonnegative(), token: z.string().min(1)});
type Owner = z.infer<typeof ownerSchema>;
export type PdfSlotOptions = Readonly<{root?: string; maxAgeMs?: number}>;
const defaultRoot = () => join(tmpdir(), `koala-manager-pdf-${process.getuid?.() ?? 'server'}`);
const hasCode = (error: unknown, ...codes: string[]) => error instanceof Error && 'code' in error && codes.includes(String(error.code));

function processAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return hasCode(error, 'EPERM'); }
}
function readOwner(slot: string): Owner | null {
  try { return ownerSchema.parse(JSON.parse(readFileSync(join(slot, 'owner.json'), 'utf8'))); }
  catch { return null; }
}
// Un posto è abbandonato se il suo processo non esiste più o se è più vecchio del tempo
// massimo di estrazione più il margine. Senza proprietario leggibile conta l'età della cartella.
function abandoned(slot: string, maxAgeMs: number, now: number): boolean {
  const owner = readOwner(slot);
  try {
    const startedAt = owner?.startedAt ?? statSync(slot).mtimeMs;
    return now - startedAt > maxAgeMs || (owner !== null && !processAlive(owner.pid));
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return false;
    throw error;
  }
}
// mkdir è atomico fra processi e fallisce su un posto esistente, anche vuoto. Il proprietario
// si scrive subito dopo; nell'intervallo il posto è recente e quindi rispettato.
function claim(slot: string, owner: Owner): boolean {
  try { mkdirSync(slot, {mode: 0o700}); }
  catch (error) { if (hasCode(error, 'EEXIST')) return false; throw error; }
  writeFileSync(join(slot, 'owner.json'), JSON.stringify(owner), {mode: 0o600});
  return true;
}
// Si toglie un posto abbandonato spostandolo prima con una rinomina: un solo processo vince.
// Se nel frattempo il posto era stato ripreso da un processo vivo, si prova a rimetterlo.
function reclaim(root: string, slot: string, maxAgeMs: number): void {
  const grave = join(root, `.stale-${randomUUID()}`);
  try { renameSync(slot, grave); }
  catch (error) { if (hasCode(error, 'ENOENT')) return; throw error; }
  if (!abandoned(grave, maxAgeMs, Date.now())) {
    try { renameSync(grave, slot); return; } catch { /* il posto è già stato ripreso: si rimuove la copia */ }
  }
  rmSync(grave, {recursive: true, force: true});
}
function gated<T>(root: string, index: number, work: () => T): T | undefined {
  const gate = join(root, `.gate-${index}`);
  try { mkdirSync(gate, {mode: 0o700}); }
  catch (error) { if (hasCode(error, 'EEXIST')) return undefined; throw error; }
  // Il lucchetto non viene recuperato per età: togliere un lucchetto vivo ricreerebbe la corsa.
  // Un arresto dentro questa brevissima sezione richiede pulizia a server fermo.
  try { return work(); } finally { rmSync(gate, {recursive: true, force: true}); }
}
function release(root: string, index: number, slot: string, token: string, retries = 10): () => void {
  return () => {
    // Si libera solo il proprio posto: se nel frattempo è stato recuperato, non si tocca.
    const removed = gated(root, index, () => {
      if (readOwner(slot)?.token === token) rmSync(slot, {recursive: true, force: true});
      return true;
    });
    if (!removed && retries > 0) setTimeout(release(root, index, slot, token, retries - 1), 10).unref();
  };
}
// mkdir e rename sono atomici fra processi: il limite vale anche con più processi Next sul server.
// Un posto lasciato da un processo terminato o oltre il tempo massimo viene recuperato.
export function acquirePdfSlot(options: PdfSlotOptions = {}): () => void {
  const root = options.root ?? defaultRoot();
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_DOCUMENT_LIMITS.timeoutMs + PDF_SLOT_MARGIN_MS;
  mkdirSync(root, {recursive: true, mode: 0o700});
  const owner: Owner = {pid: process.pid, startedAt: Date.now(), token: randomUUID()};
  for (let index = 0; index < SLOT_COUNT; index++) {
    // Percorso temporaneo creato a runtime: non è un file da includere nella build.
    const slot = join(/*turbopackIgnore: true*/ root, String(index));
    const acquired = gated(root, index, () => {
      if (claim(slot, owner)) return true;
      if (abandoned(slot, maxAgeMs, Date.now())) {
        reclaim(root, slot, maxAgeMs);
        return claim(slot, owner);
      }
      return false;
    });
    if (acquired) return release(root, index, slot, owner.token);
  }
  throw new DocumentError('Sono già in lettura due PDF. Attendi qualche secondo e riprova.');
}
