import { strToU8, zipSync, zlibSync } from "fflate";
import { KOALA_DOCX_MIME_TYPE, KOALA_PDF_MIME_TYPE } from "./source-limits.js";

/** Koala fork: invented documents for source tests, built in memory, never read from disk. */
const latin1Bytes = (value: string) =>
  Uint8Array.from(value, (c) => {
    const code = c.charCodeAt(0);
    return code <= 0xff ? code : 0x3f;
  });

const pdfString = (value: string) => `(${value.replace(/[\\()]/g, (c) => `\\${c}`)})`;

/** A small valid PDF: one compressed content stream per page, one line per entry. */
export function inventedPdf(pages: string[][]): Uint8Array {
  const objects: Array<string | Uint8Array> = [];
  const add = (value: string | Uint8Array) => {
    objects.push(value);
    return objects.length;
  };
  const catalog = add("");
  const tree = add("");
  const font = add(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  );
  const kids: number[] = [];
  for (const lines of pages) {
    const content = `BT /F1 11 Tf 14 TL 72 760 Td ${lines.map((line) => `${pdfString(line)} Tj T*`).join(" ")} ET`;
    const data = zlibSync(latin1Bytes(content));
    const stream = add(
      new Uint8Array([
        ...latin1Bytes(`<< /Length ${data.byteLength} /Filter /FlateDecode >>\nstream\n`),
        ...data,
        ...latin1Bytes("\nendstream"),
      ]),
    );
    kids.push(
      add(
        `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${stream} 0 R >>`,
      ),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] =
    `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  const parts: Uint8Array[] = [latin1Bytes("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")];
  const offsets: number[] = [];
  let length = parts[0]!.byteLength;
  objects.forEach((body, index) => {
    offsets.push(length);
    const chunk = new Uint8Array([
      ...latin1Bytes(`${index + 1} 0 obj\n`),
      ...(typeof body === "string" ? latin1Bytes(body) : body),
      ...latin1Bytes("\nendobj\n"),
    ]);
    parts.push(chunk);
    length += chunk.byteLength;
  });
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${length}\n%%EOF\n`,
  ].join("");
  parts.push(latin1Bytes(xref));
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}

const xml = (value: string) =>
  value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A minimal Word document: one paragraph per entry, split into two runs to test joining. */
export function inventedDocx(paragraphs: string[]): Uint8Array {
  const body = paragraphs
    .map((text) => {
      const middle = Math.floor(text.length / 2);
      return `<w:p w:rsidR="00A1"><w:pPr><w:pStyle w:val="Normale"/></w:pPr><w:r><w:t xml:space="preserve">${xml(text.slice(0, middle))}</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>${xml(text.slice(middle))}</w:t></w:r></w:p>`;
    })
    .join("");
  return zipSync({
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="${KOALA_DOCX_MIME_TYPE}.main+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/document.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`,
    ),
  });
}

export const INVENTED_MIME = { pdf: KOALA_PDF_MIME_TYPE, docx: KOALA_DOCX_MIME_TYPE } as const;
