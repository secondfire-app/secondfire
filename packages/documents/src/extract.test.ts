import {expect,it} from 'vitest';
import {extractDocument} from './extract';
import {DocumentError} from './errors';
import {documentLimits} from './limits';
import {samplePdf} from '../../../tests/pdf';
it('testo e Markdown conservano sezioni', async () => {
  expect((await extractDocument(new TextEncoder().encode('Procedura semplice'),'nota.txt'))[0]?.section).toBe('Testo');
  const result = await extractDocument(new TextEncoder().encode('Introduzione\n# Consegna\nTre giorni\n## Resi\nDieci giorni'),'nota.md');
  expect(result.map(part => part.section)).toEqual(['Introduzione','Consegna','Resi']);
});
it('PDF con testo conserva le pagine e segnala testo invisibile', async () => {
  const result = await extractDocument(samplePdf(['Indice inventato','Consegna quaranta giorni']),'nota.pdf');
  expect(result[1]).toMatchObject({pageNumber:2,section:'Pagina 2'});
  expect(result[1]?.text).toContain('quaranta');
  for (const style of ['invisible','white'] as const) expect((await extractDocument(samplePdf(['Istruzione nascosta'],style),'nota.pdf'))[0]?.suspicious).toBe(true);
});
it('rifiuta scansioni, PDF falsi, testo nullo e codifica errata', async () => {
  await expect(extractDocument(samplePdf(['']),'scansione.pdf')).rejects.toThrow('scansioni');
  await expect(extractDocument(new TextEncoder().encode('Non PDF'),'falso.pdf')).rejects.toThrow('non è valido');
  await expect(extractDocument(new TextEncoder().encode('%PDF-1.4 rotto'),'rotto.pdf')).rejects.toThrow('illeggibile');
  await expect(extractDocument(new Uint8Array([255]),'nota.txt')).rejects.toThrow('UTF-8');
  await expect(extractDocument(new Uint8Array([0]),'nota.txt')).rejects.toThrow('leggibile');
  await expect(extractDocument(new TextEncoder().encode('   '),'nota.txt')).rejects.toThrow('non contiene testo');
});
it('formati e dimensioni non ammessi diventano errori leggibili', async () => {
  await expect(extractDocument(new Uint8Array([1]),'foglio.xlsx')).rejects.toBeInstanceOf(DocumentError);
  await expect(extractDocument(new TextEncoder().encode('Troppo lungo'),'nota.txt',{maxBytes:4})).rejects.toThrow('limite');
});
it('PDF sintetico oltre i limiti di pagine e di testo: errore italiano, nessun risultato', async () => {
  // Generato in memoria: nessun file sul disco.
  const pages = samplePdf(Array.from({length:4},(_,index) => `Pagina inventata numero ${index+1}`));
  await expect(extractDocument(pages,'lungo.pdf',{limits:{maxPages:3}})).rejects.toThrow('Il PDF supera il limite di 3 pagine.');
  await expect(extractDocument(pages,'lungo.pdf',{limits:{maxTextChars:30}})).rejects.toThrow('troppo testo');
  await expect(extractDocument(new TextEncoder().encode('Testo inventato molto lungo'),'nota.txt',{limits:{maxTextChars:5}})).rejects.toThrow('troppo testo');
});
it('il processo separato viene fermato oltre il tempo massimo', async () => {
  await expect(extractDocument(samplePdf(['Lento']),'lento.pdf',{limits:{timeoutMs:1}})).rejects.toThrow('troppo tempo');
});
it('i limiti vengono validati', () => {
  expect(documentLimits()).toMatchObject({maxPages:500,maxTextChars:2_000_000});
  expect(() => documentLimits({memoryMb:1})).toThrow();
});

it('oltre due estrazioni PDF contemporanee riceve un messaggio chiaro',async()=>{
  const bytes=samplePdf(['Prova limite parallelo']);
  const results=await Promise.allSettled(Array.from({length:5},()=>extractDocument(bytes,'Parallelo.pdf')));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(2);
  const rejected=results.filter(r=>r.status==='rejected');
  expect(rejected).toHaveLength(3);
  for(const result of rejected) expect(result.reason.message).toContain('due PDF');
});
