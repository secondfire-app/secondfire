// Processo separato per leggere un PDF: riceve i byte su stdin e risponde una sola
// volta su stdout con JSON. Memoria e tempo sono limitati dal processo padre.
// Non vengono eseguiti JavaScript, azioni, allegati o moduli del PDF.
const [pdfjsUrl, limitsText] = process.argv.slice(2);
const limits = JSON.parse(limitsText ?? '{}');

async function readInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return new Uint8Array(Buffer.concat(chunks));
}
// Segnale prudente a livello pagina: testo invisibile o riempimento bianco.
// Non è una ricostruzione completa dei colori di sfondo del PDF.
function suspiciousPage(operators, OPS) {
  return operators.fnArray.some((op, index) => {
    const args = operators.argsArray[index] ?? [];
    return (op === OPS.setTextRenderingMode && [3, 7].includes(Number(args[0]))) ||
      (op === OPS.setFillRGBColor && (args[0] === '#ffffff' || args.every(value => value === 255)));
  });
}
async function readPages(pdf, OPS) {
  const sections = [];
  let total = 0;
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
    total += text.length;
    if (total > limits.maxTextChars) return {ok: false, reason: 'text'};
    const suspicious = suspiciousPage(await page.getOperatorList(), OPS);
    if (text) sections.push({text, section: `Pagina ${pageNumber}`, pageNumber, suspicious});
    page.cleanup();
  }
  return sections.length ? {ok: true, sections} : {ok: false, reason: 'empty'};
}
async function extract(bytes) {
  const {getDocument, OPS} = await import(pdfjsUrl);
  const task = getDocument({data: bytes, disableFontFace: true, useSystemFonts: false, stopAtErrors: true, verbosity: 0});
  try {
    const pdf = await task.promise;
    if (pdf.numPages > limits.maxPages) return {ok: false, reason: 'pages'};
    return await readPages(pdf, OPS);
  } finally {
    await task.destroy();
  }
}
let result;
try {
  result = await extract(await readInput());
} catch {
  result = {ok: false, reason: 'invalid'};
}
process.stdout.write(JSON.stringify(result), () => process.exit(0));
