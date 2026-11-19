import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { inventedDocx, inventedPdf } from "./fixtures.test-support.js";
import { pdfContentText } from "./pdf-text.js";
import {
  KOALA_DOCX_MIME_TYPE,
  KOALA_PDF_MIME_TYPE,
  KoalaSourceTextError,
  koalaSourceFormat,
  koalaSourceText,
} from "./source-text.js";

describe("Koala source reader", () => {
  it("reads the pages of a compressed PDF into citable passages", () => {
    const bytes = inventedPdf([
      ["Contratto inventato di fornitura.", "Art. 1 - Durata: dodici mesi."],
      ["Art. 2 - Prezzo: 1.000 euro al mese (IVA esclusa).", "Firmato a Città Inventata."],
    ]);
    const result = koalaSourceText(bytes, KOALA_PDF_MIME_TYPE, "contratto.pdf");
    expect(result).toEqual({
      status: "done",
      format: "pdf",
      passages: [
        { ordinal: 1, locator: "pagina 1, passaggio 1", text: "Contratto inventato di fornitura." },
        { ordinal: 2, locator: "pagina 1, passaggio 2", text: "Art. 1 - Durata: dodici mesi." },
        {
          ordinal: 3,
          locator: "pagina 2, passaggio 1",
          text: "Art. 2 - Prezzo: 1.000 euro al mese (IVA esclusa).",
        },
        { ordinal: 4, locator: "pagina 2, passaggio 2", text: "Firmato a Città Inventata." },
      ],
    });
  });

  it("reads Word paragraphs whose text is split across runs", () => {
    const bytes = inventedDocx([
      "Art. 1 - Durata: ventiquattro mesi.",
      "",
      "Clausola <finale> & firma.",
    ]);
    expect(koalaSourceText(bytes, KOALA_DOCX_MIME_TYPE).passages).toEqual([
      { ordinal: 1, locator: "paragrafo 1", text: "Art. 1 - Durata: ventiquattro mesi." },
      { ordinal: 2, locator: "paragrafo 2", text: "Clausola <finale> & firma." },
    ]);
  });

  it("reads plain text by paragraphs and splits a long one without losing words", () => {
    const long = Array.from({ length: 900 }, (_, i) => `parola${i}`).join(" ");
    const passages = koalaSourceText(strToU8(`Primo.\n\n${long}`), "text/plain").passages;
    expect(passages[0]).toMatchObject({ locator: "paragrafo 1", text: "Primo." });
    expect(passages.slice(1).map((p) => p.locator)).toEqual([
      "paragrafo 2.1",
      "paragrafo 2.2",
      "paragrafo 2.3",
    ]);
    expect(passages.every((p) => p.text.length <= 4_000)).toBe(true);
    expect(
      passages
        .slice(1)
        .map((p) => p.text)
        .join(" "),
    ).toBe(long);
  });

  it("handles PDF text operators, kerning, escapes and hex strings", () => {
    expect(
      pdfContentText(
        "BT (Uno \\(primo\\)) Tj 0 -14 Td [(Due)-300(parole)] TJ T* <54726531> Tj (Quattro) ' ET",
      ),
    ).toBe("Uno (primo)\nDue parole\nTre1\nQuattro\n");
  });

  it("keeps an unknown format as a source without passages", () => {
    expect(koalaSourceText(new Uint8Array([1, 2, 3]), "image/png", "foto.png")).toEqual({
      status: "unsupported",
      passages: [],
    });
    expect(koalaSourceFormat("application/octet-stream", "Atto.DOCX")).toBe("docx");
  });

  it("refuses damaged files and a compressed bomb", () => {
    expect(() => koalaSourceText(strToU8("non un pdf"), KOALA_PDF_MIME_TYPE)).toThrow(
      KoalaSourceTextError,
    );
    expect(() => koalaSourceText(strToU8("non uno zip"), KOALA_DOCX_MIME_TYPE)).toThrow(
      KoalaSourceTextError,
    );
    const bomb = zipSync({ "word/document.xml": new Uint8Array(5 * 1024 * 1024) }, { level: 9 });
    expect(() => koalaSourceText(bomb, KOALA_DOCX_MIME_TYPE)).toThrow(
      expect.objectContaining({ reason: "too_large" }),
    );
  });
});
