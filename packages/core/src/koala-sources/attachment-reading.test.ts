import { zlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  KOALA_ATTACHMENT_READING,
  koalaAttachmentKind,
  koalaPageRanges,
  koalaReadAttachment,
  koalaSearchAttachment,
  koalaTextPieces,
} from "./attachment-reading.js";
import { INVENTED_MIME, inventedDocx, inventedPdf } from "./fixtures.test-support.js";
import { pdfPages } from "./pdf-text.js";

// Koala fork, 20/11/2026: reading a chat attachment without a computer. Invented documents only.

const THREE_PAGES = inventedPdf([
  ["Bilancio inventato 2026 della Rossi Inventata srl.", "Ricavi: 120.000 euro."],
  ["Costi del personale: 45.000 euro.", "Ammortamenti: 8.000 euro."],
  ["Utile netto: 21.500 euro.", "Firmato: Mario Inventato."],
]);
const read = (input: Partial<Parameters<typeof koalaReadAttachment>[0]>) =>
  koalaReadAttachment({
    bytes: THREE_PAGES,
    mimeType: INVENTED_MIME.pdf,
    name: "bilancio-2026.pdf",
    readsPdf: false,
    seesImages: true,
    ...input,
  });

describe("reading a chat attachment without a computer", () => {
  it("reads every page of a three-page PDF as text when the model does not read PDFs", () => {
    const result = read({});
    expect(result.route).toBe("text");
    expect(result.text).toContain(
      'Attachment "bilancio-2026.pdf" (PDF, 3 pages). Text read by the server, pages 1-3 of 3.',
    );
    for (const words of ["Ricavi: 120.000 euro.", "Ammortamenti: 8.000 euro.", "Utile netto"])
      expect(result.text).toContain(words);
    expect(result.text).toMatch(/--- Page 1 ---[\s\S]*--- Page 2 ---[\s\S]*--- Page 3 ---/);
    expect(result.text.endsWith("[End of document.]")).toBe(true);
  });

  it("hands a short PDF itself to a model that reads PDFs, unless asked for the text", () => {
    const whole = read({ readsPdf: true });
    expect(whole).toMatchObject({ route: "document", pages: [1, 2, 3] });
    expect(whole.route === "document" && whole.pdf).toBe(THREE_PAGES);
    expect(read({ readsPdf: true, asText: true }).route).toBe("text");
  });

  it("never reads a long PDF whole: it points to search and to pages, up to a clear page cap", () => {
    const pages = Array.from({ length: KOALA_ATTACHMENT_READING.maxPages + 5 }, (_, i) => [
      `Pagina inventata numero ${i + 1}.`,
    ]);
    const long = inventedPdf(pages);
    for (const readsPdf of [true, false]) {
      const overview = read({ bytes: long, readsPdf });
      expect(overview.route).toBe("text");
      expect(overview.text).toContain("(PDF, 305 pages) is too long to read whole");
      expect(overview.text).toContain("search_attachment");
      expect(overview.text).toContain("Only the first 300 pages");
      expect(overview.text).not.toContain("Pagina inventata numero 1.");
    }
    const first = read({ bytes: long, fromPage: 1 });
    expect(first.text).toContain(`pages 1-${KOALA_ATTACHMENT_READING.pagesPerRead} of 305`);
    expect(first.text).toContain(`from_page ${KOALA_ATTACHMENT_READING.pagesPerRead + 1}`);
    const last = read({ bytes: long, fromPage: 291 });
    expect(last.text).toContain("pages 291-300 of 305");
    expect(last.text).toContain(`Pages after ${KOALA_ATTACHMENT_READING.maxPages} cannot be read`);
    expect(read({ bytes: long, fromPage: 301 })).toMatchObject({ route: "none" });
    expect(read({ bytes: long, fromPage: 301 }).text).toContain("only the first 300");
  });

  it("sends the scanned pages of a long PDF as a PDF of only the pages asked for", () => {
    const pages = Array.from({ length: 40 }, (_, i) =>
      i === 4 || i === 5 ? [] : [`Pagina inventata ${i + 1}: importo ${1000 + i} euro.`],
    );
    const long = inventedPdf(pages);
    const overview = read({ bytes: long, readsPdf: true });
    expect(overview.text).toContain(
      "Pages without readable text (probably scanned), which search cannot find: 5-6.",
    );
    const scanned = read({ bytes: long, readsPdf: true, fromPage: 4, toPage: 7 });
    expect(scanned).toMatchObject({ route: "document", pages: [4, 5, 6, 7] });
    if (scanned.route !== "document") throw new Error("expected a document");
    expect(scanned.text).toContain("pages 4-7 follow as a PDF of only those pages");
    // The model gets those four pages and nothing else; the file is the same plus a small update.
    expect(pdfPages(scanned.pdf).map((text) => text.trim())).toEqual([
      "Pagina inventata 4: importo 1003 euro.",
      "",
      "",
      "Pagina inventata 7: importo 1006 euro.",
    ]);
    expect(scanned.pdf.byteLength - long.byteLength).toBeLessThan(400);
    expect(pdfPages(long)).toHaveLength(40);
    // Pages with text, or a model that cannot read PDFs: the text, with the gap said plainly.
    expect(read({ bytes: long, readsPdf: true, fromPage: 7, toPage: 8 }).route).toBe("text");
    const asText = read({ bytes: long, readsPdf: false, fromPage: 4, toPage: 7 });
    expect(asText.text).toContain(
      "Pages 5-6 have no readable text and this model cannot read scanned pages",
    );
    expect(read({ bytes: long, readsPdf: true, fromPage: 5, toPage: 20 })).toMatchObject({
      route: "document",
      pages: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    });
  });

  it("finds passages of a long PDF and of a Word file by words, with their page or paragraph", () => {
    const pages = Array.from({ length: 40 }, (_, i) =>
      i === 36
        ? ["Utile netto dell'esercizio: 21.500 euro.", "Proposta di destinazione a riserva."]
        : i === 5
          ? []
          : [`Pagina inventata ${i + 1}: costi diversi ${i} euro.`],
    );
    const found = koalaSearchAttachment({
      bytes: inventedPdf(pages),
      mimeType: INVENTED_MIME.pdf,
      name: "bilancio-lungo.pdf",
      query: "utili netti dell'esercizio",
    });
    expect(found.found).toBeGreaterThan(0);
    expect(found.text).toContain("(PDF, 40 pages)");
    expect(
      found.text.indexOf("[pagina 37, passaggio 1] Utile netto dell'esercizio: 21.500 euro."),
    ).toBeGreaterThan(0);
    expect(found.text).toContain("Pages without readable text, which search cannot find: 6.");
    const word = koalaSearchAttachment({
      bytes: inventedDocx(["Premessa inventata.", "La scadenza del contratto è il 31 dicembre."]),
      mimeType: INVENTED_MIME.docx,
      name: "contratto.docx",
      query: "scadenza contratto",
    });
    expect(word.text).toContain("[paragrafo 2] La scadenza del contratto è il 31 dicembre.");
    expect(
      koalaSearchAttachment({
        bytes: inventedDocx(["Premessa inventata."]),
        mimeType: INVENTED_MIME.docx,
        name: "contratto.docx",
        query: "fattura",
      }),
    ).toMatchObject({ found: 0 });
  });

  it("finds the pages of a PDF kept in a compressed object stream", () => {
    const content = zlibSync(
      new TextEncoder().encode("BT /F1 11 Tf 72 760 Td (Pagina in un flusso.) Tj ET"),
    );
    const members = [
      [1, "<< /Type /Catalog /Pages 2 0 R >>"],
      [2, "<< /Type /Pages /Kids [5 0 R] /Count 1 >>"],
      [3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"],
      [5, "<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>"],
    ] as const;
    let header = "";
    let body = "";
    for (const [id, dict] of members) {
      header += `${id} ${body.length} `;
      body += `${dict}\n`;
    }
    const packed = zlibSync(new TextEncoder().encode(header + body));
    const bytes = new Uint8Array([
      ...new TextEncoder().encode(
        `%PDF-1.5\n4 0 obj\n<< /Length ${content.byteLength} /Filter /FlateDecode >>\nstream\n`,
      ),
      ...content,
      ...new TextEncoder().encode(
        `\nendstream\nendobj\n6 0 obj\n<< /Type /ObjStm /N 4 /First ${header.length} /Length ${packed.byteLength} /Filter /FlateDecode >>\nstream\n`,
      ),
      ...packed,
      ...new TextEncoder().encode(
        "\nendstream\nendobj\ntrailer\n<< /Size 7 /Root 1 0 R >>\n%%EOF\n",
      ),
    ]);
    expect(pdfPages(bytes).map((text) => text.trim())).toEqual(["Pagina in un flusso."]);
  });

  it("says plainly that a scanned PDF has no text, and never guesses", () => {
    const scanned = inventedPdf([[], [], []]);
    const result = read({ bytes: scanned });
    expect(result).toMatchObject({ route: "text", scanned: true });
    expect(result.text).toContain("probably a scanned document");
    expect(result.text).toContain("do not guess its contents");
    // A model that reads PDFs gets the scan itself and reads it.
    expect(read({ bytes: scanned, readsPdf: true }).route).toBe("document");
  });

  it("marks the empty pages of a PDF that has text elsewhere", () => {
    const mixed = inventedPdf([["Prima pagina inventata."], [], ["Terza pagina inventata."]]);
    const result = read({ bytes: mixed });
    expect(result.text).toContain("Pages 2 have no readable text");
    expect(result.text).toContain("(no readable text on this page: it may be a scanned image)");
  });

  it("reads a Word document and a CSV in parts", () => {
    const docx = koalaReadAttachment({
      bytes: inventedDocx(["Contratto inventato.", "Art. 1 - Durata: dodici mesi."]),
      mimeType: INVENTED_MIME.docx,
      name: "contratto.docx",
      readsPdf: true,
      seesImages: true,
    });
    expect(docx.route).toBe("text");
    expect(docx.text).toContain('Attachment "contratto.docx" (Word document), part 1 of 1.');
    expect(docx.text).toContain("Contratto inventato.\nArt. 1 - Durata: dodici mesi.");
    const rows = Array.from({ length: 1200 }, (_, i) => `${i + 1};Cliente inventato ${i + 1};100`);
    const csv = new TextEncoder().encode(["n;cliente;importo", ...rows].join("\n"));
    const first = koalaReadAttachment({
      bytes: csv,
      mimeType: "text/csv",
      name: "clienti.csv",
      readsPdf: false,
      seesImages: false,
    });
    expect(first.text).toMatch(/part 1 of [2-9]\./);
    expect(first.text).toContain("n;cliente;importo");
    expect(first.text).toContain(
      '[More: call read_attachment with file "clienti.csv" and part 2. It is long: to find something, call search_attachment',
    );
    const second = koalaReadAttachment({
      bytes: csv,
      mimeType: "text/csv",
      name: "clienti.csv",
      part: 2,
      readsPdf: false,
      seesImages: false,
    });
    expect(second.text).toContain("part 2 of");
    expect(second.text).not.toContain("n;cliente;importo");
  });

  it("gives images to a model that sees them, and says when it cannot", () => {
    const png = {
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: "image/png",
      name: "foto.png",
    };
    expect(koalaReadAttachment({ ...png, readsPdf: false, seesImages: true }).route).toBe("image");
    expect(koalaReadAttachment({ ...png, readsPdf: false, seesImages: false })).toMatchObject({
      route: "none",
    });
  });

  it("refuses damaged files and other types clearly", () => {
    const damaged = read({ bytes: new TextEncoder().encode("non un pdf") });
    expect(damaged).toMatchObject({ route: "none" });
    expect(damaged.text).toContain("could not be read");
    const zip = koalaReadAttachment({
      bytes: new Uint8Array([80, 75, 3, 4]),
      mimeType: "application/zip",
      name: "archivio.zip",
      readsPdf: true,
      seesImages: true,
    });
    expect(zip.text).toContain("cannot be read without a computer");
    expect(koalaAttachmentKind("text/csv", "x.csv")).toBe("text");
    expect(koalaPageRanges([1, 2, 3, 7, 9, 10])).toBe("1-3, 7, 9-10");
  });

  it("cuts text at line or word boundaries, never losing any", () => {
    const text = Array.from({ length: 3000 }, (_, i) => `parola${i}`).join(" ");
    const pieces = koalaTextPieces(text, 1000);
    expect(pieces.every((piece) => piece.length <= 1000)).toBe(true);
    expect(pieces.join(" ")).toBe(text);
  });
});
