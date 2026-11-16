import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { MemorySheetDocument } from "@rakazo/contracts";
import { X } from "lucide-react";
import { useId, useRef } from "react";

export function MemoryBottomSheet({
  document,
  error,
  count,
  onClose,
  onOpen,
}: {
  document: MemorySheetDocument | null;
  error: string | null;
  count: number;
  onClose: () => void;
  onOpen: () => void;
}) {
  const { t, i18n } = useLingui();
  const title = useId();
  const sheet = useRef<HTMLElement>(null);
  const start = useRef<number | null>(null);
  const date = document?.saidAt;
  const dateLabel =
    date && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) && !Number.isNaN(Date.parse(date))
      ? new Intl.DateTimeFormat(i18n.locale, { dateStyle: "long", timeZone: "UTC" }).format(
          new Date(date),
        )
      : date;
  // Render the preview as text, so clipped markdown controls never become invisible tab stops.
  const preview = document?.body
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/[*_`]/g, "")
    .trim();
  return (
    <article
      className="memory-bottom-sheet"
      data-sidebar-swipe="ignore"
      aria-label={t`Selected sheet`}
      aria-labelledby={document ? title : undefined}
      ref={sheet}
    >
      <div
        className="memory-sheet-drag"
        aria-hidden="true"
        onPointerDown={(event) => {
          start.current = event.clientY;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (start.current !== null && sheet.current)
            sheet.current.style.transform = `translateY(${Math.max(0, event.clientY - start.current)}px)`;
        }}
        onPointerUp={(event) => {
          const distance = start.current === null ? 0 : event.clientY - start.current;
          start.current = null;
          if (sheet.current) sheet.current.style.transform = "";
          if (distance > 60) onClose();
        }}
        onPointerCancel={() => {
          start.current = null;
          if (sheet.current) sheet.current.style.transform = "";
        }}
      >
        <span />
      </div>
      <button type="button" className="memory-close" aria-label={t`Close`} onClick={onClose}>
        <X size={20} />
      </button>
      <div aria-live="polite" aria-atomic="true">
        {error ? (
          <p role="alert">{error}</p>
        ) : !document ? (
          <p role="status">
            <Trans>Loading...</Trans>
          </p>
        ) : (
          <>
            <div className="memory-breadcrumb">
              <span className="memory-dot" style={{ background: document.color }} />
              {document.agentName || t`Unfiled`}
            </div>
            <h2 id={title}>{document.title}</h2>
            <div className="memory-origin">
              {document.saidBy ? (
                <div>
                  <small>
                    <Trans>Said by</Trans>
                  </small>
                  {document.saidBy}
                </div>
              ) : null}
              {dateLabel ? (
                <div>
                  <small>
                    <Trans>When</Trans>
                  </small>
                  {dateLabel}
                </div>
              ) : null}
            </div>
            <p className="memory-sheet-preview">{preview}</p>
            <p className="memory-sheet-count">
              <Plural value={count} one="# linked sheet" other="# linked sheets" />
            </p>
          </>
        )}
      </div>
      <button type="button" className="memory-button primary" onClick={onOpen} disabled={!document}>
        <Trans>Open sheet</Trans>
      </button>
    </article>
  );
}
