import { describe, expect, it } from "vitest";
import { mailAttachments } from "./secondfire-mail-attachments.js";

// A flat PDF with an unrelated count in a text stream. Byte offsets point to the real page tree.
function document(count = 2) {
  let pdf = "%PDF-1.7\n";
  const objects = [
    "<</Type /Catalog\n/Pages 2 0 R>>",
    `<</Type /Pages\n/Count ${count}\n/Kids [3 0 R 4 0 R]>>`,
    ...[1, 2].map(() => "<</Type /Page\n/Contents 5 0 R\n/Parent 2 0 R>>"),
    "<</Length 29>>\nstream\nBT (/Count 77 /Page) Tj ET\nendstream",
  ];
  let table = "xref\n0 6\n0000000000 65535 f \n";
  for (const [index, value] of objects.entries()) {
    table += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf += `${index + 1} 0 obj\n${value}\nendobj\n`;
  }
  return `${pdf}${table}trailer\n<</Size 6\n/Root 1 0 R>>\nstartxref\n${pdf.length}\n%%EOF\n`;
}

const attachment = (text: string) => ({
  filename: "plan.pdf",
  data: Buffer.from(text).toString("base64"),
});

describe("Home mail attachments", () => {
  it("only sends the selected bytes, even when two documents have the same name", () => {
    const first = attachment(document());
    const second = attachment(document().replace("77", "42"));
    const files = [first, second];
    const summary = { name: "plan.pdf", mimeType: "application/pdf", pages: 2, previewable: true };
    expect(mailAttachments(files, undefined)).toEqual([summary, summary]);
    expect(mailAttachments(files, 1)).toEqual([
      summary,
      { ...summary, preview: { type: "application/pdf", base64: second.data } },
    ]);
    expect(mailAttachments(files, 2)).toEqual([summary, summary]);
  });

  it("omits unverified page counts, including stale counts in incremental updates", () => {
    for (const value of [
      document(77),
      document().replace("4 0 R]", "3 0 R]"),
      document().replace("xref", "xxxx"),
      `${document()}startxref\n0\n%%EOF`,
    ]) {
      expect(mailAttachments([attachment(value)], undefined)?.[0]?.pages).toBeUndefined();
    }
  });

  it("never follows paths or renders conflicting sources, oversized or non-document data", () => {
    const pdf = attachment(document());
    for (const entry of [
      { filename: pdf.filename, path: "plan.pdf" },
      { ...pdf, fileName: "another.pdf" },
      { ...pdf, url: "https://example.test/plan.pdf" },
      { ...pdf, data: "broken" },
      { ...pdf, data: "a".repeat(8 * 1024 * 1024 + 4) },
      attachment("<p>other content</p>"),
    ]) {
      expect(mailAttachments([entry], 0)).toEqual([
        { name: entry.filename, mimeType: "application/pdf" },
      ]);
    }
  });
});
