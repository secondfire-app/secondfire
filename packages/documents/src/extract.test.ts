import {expect,it} from 'vitest';
import {extractDocument} from './extract';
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
  await expect(extractDocument(new Uint8Array([255]),'nota.txt')).rejects.toThrow('UTF-8');
  await expect(extractDocument(new Uint8Array([0]),'nota.txt')).rejects.toThrow('leggibile');
});
