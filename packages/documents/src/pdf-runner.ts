import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import type { TextSection } from '@koala/core';
import { acquirePdfSlot, PDF_SLOT_MARGIN_MS } from './pdf-slots';
import { DocumentError } from './errors';
import type { DocumentLimits } from './limits';

const sectionSchema = z.object({text: z.string().min(1), section: z.string().min(1).max(240), pageNumber: z.number().int().positive(), suspicious: z.boolean()});
const resultSchema = z.discriminatedUnion('ok', [
  z.object({ok: z.literal(true), sections: z.array(sectionSchema).min(1)}),
  z.object({ok: z.literal(false), reason: z.enum(['pages', 'text', 'empty', 'invalid'])}),
]);
const messages = (limits: DocumentLimits): Readonly<Record<string, string>> => ({
  pages: `Il PDF supera il limite di ${limits.maxPages} pagine.`,
  text: 'Il PDF contiene troppo testo. Dividilo in file più piccoli.',
  empty: 'Il PDF non contiene testo leggibile. Le scansioni e le immagini non sono ancora supportate.',
  invalid: 'Il PDF è illeggibile o protetto da password. Scegli un PDF con testo.',
  timeout: 'Il PDF richiede troppo tempo per essere letto. Dividilo in file più piccoli.',
  crashed: 'Il PDF è troppo complesso da leggere. Dividilo in file più piccoli.',
});
// Il segmento del percorso è composto a runtime: il bundler non sostituisce la risoluzione.
const DOCUMENT_PACKAGE = ['@koala', 'documents', 'package.json'].join('/');
const PDFJS_ENTRY = ['pdfjs-dist', 'legacy', 'build', 'pdf.mjs'].join('/');
function workerPaths() {
  const source = fileURLToPath(import.meta.url);
  const here = createRequire(source).resolve(DOCUMENT_PACKAGE);
  return {worker: join(dirname(here), 'src', 'pdf-worker.mjs'), pdfjs: pathToFileURL(createRequire(here).resolve(PDFJS_ENTRY)).href};
}
// Legge il PDF in un processo Node separato: heap limitato, tempo massimo, uscita
// limitata, nessuna variabile d'ambiente del server (quindi nessuna chiave).
export async function extractPdf(bytes: Uint8Array, limits: DocumentLimits): Promise<TextSection[]> {
  const release = acquirePdfSlot({maxAgeMs: limits.timeoutMs + PDF_SLOT_MARGIN_MS});
  try { return await runPdf(bytes, limits); } finally { release(); }
}
function runPdf(bytes: Uint8Array, limits: DocumentLimits): Promise<TextSection[]> {
  const text = messages(limits);
  const {worker, pdfjs} = workerPaths();
  const maxOutput = limits.maxTextChars * 4 + limits.maxPages * 256 + 65_536;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`--max-old-space-size=${limits.memoryMb}`, worker, pdfjs, JSON.stringify(limits)], {stdio: ['pipe', 'pipe', 'ignore'], env: {NODE_ENV: 'production'}});
    const chunks: Buffer[] = [];
    let size = 0, failure: string | null = null;
    const stop = (reason: string) => { failure ??= reason; child.kill('SIGKILL'); };
    const timer = setTimeout(() => stop('timeout'), limits.timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxOutput) stop('text'); else chunks.push(chunk);
    });
    child.on('error', () => stop('crashed'));
    child.stdin.on('error', () => stop('crashed'));
    child.on('close', code => {
      clearTimeout(timer);
      if (failure) return reject(new DocumentError(text[failure]));
      const parsed = code === 0 ? resultSchema.safeParse(safeJson(Buffer.concat(chunks).toString('utf8'))) : null;
      if (!parsed?.success) return reject(new DocumentError(text.crashed));
      if (!parsed.data.ok) return reject(new DocumentError(text[parsed.data.reason]));
      resolve(parsed.data.sections);
    });
    child.stdin.end(Buffer.from(bytes));
  });
}
function safeJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return null; }
}
