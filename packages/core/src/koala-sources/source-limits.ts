/** Koala fork, memoria fase 2: bounds of the source reader, shared by every format. */
export const KOALA_SOURCE_LIMITS = {
  /** Uncompressed XML or content stream read from one document. */
  inflatedBytes: 32 * 1024 * 1024,
  /** Inflated size per compressed byte above which data is treated as a bomb. */
  ratio: 200,
  passages: 5_000,
  passageChars: 4_000,
} as const;

export const KOALA_DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const KOALA_PDF_MIME_TYPE = "application/pdf";

export class KoalaSourceTextError extends Error {
  constructor(readonly reason: "unreadable" | "too_large") {
    super(reason === "too_large" ? "Documento troppo grande" : "Documento non leggibile");
  }
}
