import { documentMediaType, type TextSection } from '@koala/core';
import { DocumentError } from './errors';
import { documentLimits, type DocumentLimits } from './limits';
import { extractPdf } from './pdf-runner';
export type ExtractOptions = Readonly<{maxBytes?: number; limits?: Partial<DocumentLimits>}>;
function textSections(text: string, markdown: boolean, maxTextChars: number): TextSection[] {
  if (text.includes('\0')) throw new DocumentError('Il file non contiene testo leggibile.');
  if (!text.trim()) throw new DocumentError('Il file non contiene testo.');
  if (text.length > maxTextChars) throw new DocumentError('Il documento contiene troppo testo. Dividilo in file più piccoli.');
  if (!markdown) return [{text,section: 'Testo',pageNumber: null}];
  const sections: TextSection[] = [];
  let title = 'Introduzione', lines: string[] = [];
  for (const line of text.split('\n')) {
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      if (lines.join('\n').trim()) sections.push({text: lines.join('\n'),section: title,pageNumber: null});
      title = heading[1]!.trim().slice(0,240); lines = [line];
    } else lines.push(line);
  }
  if (lines.join('\n').trim()) sections.push({text: lines.join('\n'),section: title,pageNumber: null});
  return sections;
}
function mediaType(fileName: string, size: number, maxBytes?: number) {
  try { return documentMediaType(fileName,size,maxBytes); }
  catch (error) { throw new DocumentError(error instanceof Error ? error.message : 'Formato del file non ammesso.'); }
}
// Testo e Markdown si leggono qui; il PDF in un processo separato con limiti.
export async function extractDocument(bytes: Uint8Array, fileName: string, options: ExtractOptions = {}): Promise<TextSection[]> {
  const limits = documentLimits(options.limits);
  const type = mediaType(fileName,bytes.byteLength,options.maxBytes);
  if (type !== 'application/pdf') {
    let text: string;
    try { text = new TextDecoder('utf-8',{fatal: true}).decode(bytes); }
    catch { throw new DocumentError('Il testo deve essere salvato in UTF-8.'); }
    return textSections(text,type==='text/markdown',limits.maxTextChars);
  }
  if (new TextDecoder().decode(bytes.slice(0,5)) !== '%PDF-') throw new DocumentError('Il file PDF non è valido.');
  return extractPdf(bytes,limits);
}
