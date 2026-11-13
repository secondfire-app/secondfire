import { documentMediaType, type TextSection } from '@koala/core';
const MAX_TEXT = 2_000_000;
function textSections(text: string, markdown: boolean): TextSection[] {
  if (text.includes('\0')) throw new Error('Il file non contiene testo leggibile.');
  if (!text.trim()) throw new Error('Il file non contiene testo.');
  if (text.length > MAX_TEXT) throw new Error('Il documento contiene troppo testo. Dividilo in file più piccoli.');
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
export async function extractDocument(bytes: Uint8Array, fileName: string, maxBytes?: number): Promise<TextSection[]> {
  const mediaType = documentMediaType(fileName,bytes.byteLength,maxBytes);
  if (mediaType !== 'application/pdf') {
    let text: string;
    try { text = new TextDecoder('utf-8',{fatal: true}).decode(bytes); }
    catch { throw new Error('Il testo deve essere salvato in UTF-8.'); }
    return textSections(text,mediaType==='text/markdown');
  }
  if (new TextDecoder().decode(bytes.slice(0,5)) !== '%PDF-') throw new Error('Il file PDF non è valido.');
  const {getDocument, OPS} = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // Non vengono eseguiti JavaScript, azioni, allegati o moduli del PDF.
  const task = getDocument({data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false, stopAtErrors: true, verbosity: 0});
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 500) throw new Error('Il PDF supera il limite di 500 pagine.');
    const result: TextSection[] = [];
    let total = 0;
    for (let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
      total += text.length;
      if (total > MAX_TEXT) throw new Error('Il PDF contiene troppo testo. Dividilo in file più piccoli.');
      const operators = await page.getOperatorList();
      // Segnale prudente a livello pagina: testo invisibile o riempimento bianco.
      // Non è una ricostruzione completa dei colori di sfondo del PDF.
      const suspicious = operators.fnArray.some((op,index) => {
        const args = operators.argsArray[index] as unknown[];
        return (op === OPS.setTextRenderingMode && [3,7].includes(Number(args[0]))) ||
          (op === OPS.setFillRGBColor && (args[0] === '#ffffff' || args.every(value => value === 255)));
      });
      if (text) result.push({text,section: `Pagina ${pageNumber}`,pageNumber,suspicious});
      page.cleanup();
    }
    if (!result.length) throw new Error('Il PDF non contiene testo leggibile. Le scansioni e le immagini non sono ancora supportate.');
    return result;
  } catch (error) {
    if (error instanceof Error && /^(Il PDF|Il documento)/.test(error.message)) throw error;
    throw new Error('Il PDF è illeggibile o protetto da password. Scegli un PDF con testo.');
  } finally { await task.destroy(); }
}
