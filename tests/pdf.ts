// PDF inventato, generato senza font esterni né dati reali.
export function samplePdf(pages: readonly string[], style: 'normal' | 'invisible' | 'white' = 'normal'): Uint8Array {
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const refs: number[] = [];
  for (const text of pages) {
    const pageId = objects.length+1, streamId = pageId+1;
    refs.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streamId} 0 R >>`);
    const escaped = text.replace(/[\\()]/g,'\\$&');
    const stream = text ? `BT /F1 12 Tf 50 780 Td ${style==='invisible' ? '3 Tr' : style==='white' ? '1 1 1 rg' : ''} (${escaped}) Tj ET` : '0 0 0 rg 30 30 300 300 re f';
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${refs.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  let result = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object,index) => { offsets.push(Buffer.byteLength(result)); result += `${index+1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(result);
  result += `xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Uint8Array(Buffer.from(result));
}
