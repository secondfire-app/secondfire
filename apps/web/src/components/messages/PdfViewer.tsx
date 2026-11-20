import { useLingui } from "@lingui/react/macro";
import { Spinner } from "@rakazo/ui-web";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { openPdfDocument } from "../../lib/pages/koala-pdf-document";

type PageSize = { width: number; height: number };

/** Caps one page's canvas so a long PDF stays inside Safari's canvas memory on a phone. */
const MAX_CANVAS_PIXELS = 4_000_000;
const MAX_PIXEL_RATIO = 2;
/** Pages start drawing this far before they scroll into view. */
const PRELOAD_MARGIN = "600px";

/**
 * Koala: draws every page of the PDF on a canvas with pdf.js, in place of the iframe that Safari
 * on iPhone left white. Pages draw as they come near the screen.
 */
export function PdfViewer({ bytes, title }: { bytes: Uint8Array; title: string }) {
  const { t } = useLingui();
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; document: PDFDocumentProxy; pages: PageSize[] }
    | { status: "error" }
  >({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    const opened = openPdfDocument(bytes);
    setState({ status: "loading" });
    void opened.document
      .then(async (document) => {
        if (cancelled) return;
        const pages = await Promise.all(
          Array.from({ length: document.numPages }, async (_, index) => {
            const viewport = (await document.getPage(index + 1)).getViewport({ scale: 1 });
            return { width: viewport.width, height: viewport.height };
          }),
        );
        if (!cancelled) setState({ status: "ready", document, pages });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
      opened.close();
    };
  }, [bytes]);

  if (state.status === "loading") {
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        <Spinner aria-label={t`Loading preview…`} />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div
        role="alert"
        className="m-5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-destructive"
      >
        {t`Could not load this file.`}
      </div>
    );
  }
  const count = state.pages.length;
  return (
    <div
      role="document"
      aria-label={title}
      data-pdf-preview
      className="flex h-full flex-col items-center gap-3 overflow-y-auto overscroll-contain bg-muted/40 p-3 sm:gap-4 sm:p-6"
    >
      {state.pages.map((size, index) => {
        const page = index + 1;
        return (
          <PdfPage
            key={page}
            document={state.document}
            pageNumber={page}
            size={size}
            label={t`Page ${page} of ${count}`}
          />
        );
      })}
    </div>
  );
}

function PdfPage({
  document,
  pageNumber,
  size,
  label,
}: {
  document: PDFDocumentProxy;
  pageNumber: number;
  size: PageSize;
  label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: PRELOAD_MARGIN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!visible || !element) return;
    let cancelled = false;
    let task: { cancel: () => void } | undefined;
    void document
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const cssWidth = element.clientWidth || size.width;
        const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
        const wanted = (cssWidth / size.width) * ratio;
        const fit = Math.sqrt(MAX_CANVAS_PIXELS / (size.width * size.height));
        const viewport = page.getViewport({ scale: Math.min(wanted, fit) });
        element.width = Math.floor(viewport.width);
        element.height = Math.floor(viewport.height);
        const render = page.render({ canvas: element, viewport });
        task = render;
        return render.promise;
      })
      .catch((error: unknown) => {
        if (cancelled || (error as { name?: string })?.name === "RenderingCancelledException") {
          return;
        }
        setFailed(true);
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [document, pageNumber, size, visible]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      data-pdf-page={pageNumber}
      data-pdf-failed={failed || undefined}
      style={{ aspectRatio: `${size.width} / ${size.height}` }}
      className="block h-auto w-full max-w-[880px] shrink-0 rounded-sm bg-white shadow-sm ring-1 ring-foreground/10"
    />
  );
}
