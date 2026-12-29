/**
 * Read a direct, flat page tree in a PDF with one ordinary cross-reference table.
 * Follow the trailer's references, never count words in the content or metadata.
 * Omit the number for object streams, edits, encryption or anything ambiguous.
 */
export function pdfPages(bytes: Buffer) {
  const end = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(bytes.subarray(-128).toString("latin1"));
  if (!end) return;
  const start = Number(end[1]);
  if (bytes.length - start > 256 * 1024) return;
  const table = bytes.subarray(start).toString("latin1");
  const header = /^xref\s+0 (\d+) *\r?\n/.exec(table);
  if (!header) return;
  const size = Number(header[1]);
  const trailer = table.slice(header[0].length + 20 * size);
  const root =
    /^trailer\s*<<\s*\/Size (\d+)\s*\/Root (\d+) 0 R(?:\s*\/Info \d+ 0 R)?\s*>>\s*startxref/.exec(
      trailer,
    );
  if (!root || Number(root[1]) !== size) return;

  const object = (id: number) => {
    if (id < 1 || id >= size) return;
    const row = header[0].length + 20 * id;
    const entry = /^(\d{10}) 00000 n[ \r]\n$/.exec(table.slice(row, row + 20));
    if (!entry) return;
    const offset = Number(entry[1]);
    const text = bytes.subarray(offset, Math.min(start, offset + 8192)).toString("latin1");
    const prefix = `${id} 0 obj`;
    const stop = text.indexOf("endobj");
    if (stop < 0 || !text.startsWith(prefix)) return;
    return text.slice(prefix.length, stop).trim();
  };
  const catalog = object(Number(root[2]));
  const ref = catalog && /^<<\s*\/Type\s*\/Catalog\s*\/Pages (\d+) 0 R\b/.exec(catalog);
  if (!ref) return;
  const tree = object(Number(ref[1]));
  const pages =
    tree && /^<<\s*\/Type\s*\/Pages\s*\/Count (\d+)\s*\/Kids\s*\[([\dR\s]+)\]\s*>>$/.exec(tree);
  if (!pages) return;
  const count = Number(pages[1]);
  const ids = pages[2]!.trim().split(/ 0 R\s*/);
  if (
    !count ||
    count > 256 ||
    ids.pop() !== "" ||
    ids.length !== count ||
    new Set(ids).size !== count
  )
    return;
  for (const id of ids) {
    if (!/^[1-9]\d*$/.test(id)) return;
    const page = object(Number(id));
    if (!page || !/^<<\s*\/Type\s*\/Page\b/.test(page) || !page.endsWith(`/Parent ${ref[1]} 0 R>>`))
      return;
  }
  return count;
}
