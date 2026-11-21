import type { PDFDocumentProxy } from "pdfjs-dist";

type PdfJs = typeof import("pdfjs-dist");

let loading: Promise<PdfJs> | undefined;

/** pdf.js loads only when a PDF preview opens, with its worker served from the app's origin. */
function loadPdfJs(): Promise<PdfJs> {
  loading ??= Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]).then(
    ([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    },
    (error: unknown) => {
      // A failed chunk load (offline, new deploy) can succeed on the next preview.
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** A PDF being opened; `close` frees its worker whether or not it finished opening. */
export type OpenedPdf = { document: Promise<PDFDocumentProxy>; close: () => void };

/**
 * Koala: opens a PDF for drawing pages on canvases. Safari on iPhone draws a PDF in an iframe as a
 * blank page, so the preview no longer depends on the browser's own PDF viewer.
 */
export function openPdfDocument(bytes: Uint8Array): OpenedPdf {
  let closed = false;
  let destroy: (() => Promise<void>) | undefined;
  const document = loadPdfJs().then((pdfjs) => {
    if (closed) throw new Error("PDF preview closed");
    const task = pdfjs.getDocument({
      // pdf.js moves the buffer into its worker; a copy keeps the caller's bytes for the download.
      data: bytes.slice(),
      // The app's Content-Security-Policy has no 'wasm-unsafe-eval'; the JavaScript decoders run.
      useWasm: false,
      // Interactive forms are not shown, so XFA stays off.
      enableXfa: false,
    });
    destroy = () => task.destroy();
    return task.promise;
  });
  return {
    document,
    close: () => {
      closed = true;
      void destroy?.().catch(() => {});
    },
  };
}
