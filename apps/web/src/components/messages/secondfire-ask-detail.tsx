import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@secondfire/chat-ui/web";
import { cutWholeMarks } from "@secondfire/core"; // SECONDFIRE: reversing-marks
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

const COLLAPSE_AFTER_LINES = 24;
const COLLAPSE_AFTER_CHARS = 1_600;
const PREVIEW_LINES = 16;
const PREVIEW_CHARS = 1_200;

/**
 * Splits a very long detail on a clean line or word boundary so text is never clipped mid-line
 * inside a hidden scroll box. Returns null when the full detail should render directly.
 */
function askDetailPreview(detail: string, markdown: boolean): string | null {
  const lines = detail.split("\n");
  if (detail.length <= COLLAPSE_AFTER_CHARS && lines.length <= COLLAPSE_AFTER_LINES) return null;

  let taken = 0;
  let endLine = 0;
  let inFence = false;
  let lastSafeLine = 0;
  for (let i = 0; i < lines.length && i < PREVIEW_LINES; i++) {
    const line = lines[i]!;
    const nextChars = taken + line.length + (i > 0 ? 1 : 0);
    if (nextChars > PREVIEW_CHARS) break;
    if (markdown && /^\s*(?:```|~~~)/.test(line)) inFence = !inFence;
    taken = nextChars;
    endLine = i + 1;
    if (!inFence) lastSafeLine = endLine;
  }

  const cutLine = markdown ? lastSafeLine : endLine;
  if (cutLine > 0 && cutLine < lines.length) {
    return `${lines.slice(0, cutLine).join("\n").trimEnd()}\n…`;
  }
  if (markdown) return null;

  // Single very long paragraph without line breaks: cut on the last space before PREVIEW_CHARS.
  const slice = detail.slice(0, PREVIEW_CHARS);
  const space = slice.lastIndexOf(" ");
  const boundary = space > PREVIEW_CHARS / 2 ? space : PREVIEW_CHARS;
  return `${cutWholeMarks(detail, boundary).trimEnd()}…`; // SECONDFIRE: reversing-marks
}

function detailPreClassName(
  variant: "card" | "settled" | "site-detail",
  detailFormat: "text" | "code" | undefined,
  compact: boolean,
): string {
  if (variant === "settled") {
    return detailFormat === "text"
      ? "ms-5 mt-1 whitespace-pre-wrap break-words border-s border-border py-1 ps-3 font-sans text-body-sm leading-[1.5] text-muted-foreground"
      : "ms-5 mt-1 whitespace-pre-wrap break-all border-s border-border py-1 ps-3 font-mono text-body-sm leading-[1.5] text-muted-foreground";
  }
  if (variant === "site-detail") {
    return "mt-1 whitespace-pre-wrap break-words border-s border-border py-1 ps-3 font-mono text-body-sm leading-[1.5] text-muted-foreground";
  }
  if (detailFormat === "text") {
    return "mt-3 whitespace-pre-wrap break-words font-sans text-body-lg leading-[1.5] text-foreground";
  }
  if (compact) {
    return "mt-1.5 whitespace-pre-wrap break-all font-mono text-body-sm leading-[1.5] text-muted-foreground";
  }
  return "mt-2.5 whitespace-pre-wrap break-words rounded-lg border border-border/60 bg-background/50 px-3 py-2 font-mono text-body-sm leading-[1.55] text-foreground/90";
}

/**
 * Renders an AskCard's detail inline without an internal vertical scroll box that clips lines
 * on macOS/web. Very long details collapse on a clean line boundary behind an explicit "Show all"
 * / "Show less" button, except computer proposals and mandatory confirmations, which always render in full.
 */
export function SecondfireAskDetail({
  detail,
  detailDirection,
  detailFormat,
  markdown,
  compact,
  neverCollapse,
  variant = "card",
  omitTestId,
}: {
  detail: string;
  detailDirection: "ltr" | "rtl" | "auto";
  detailFormat?: "text" | "code";
  markdown: boolean;
  compact: boolean;
  neverCollapse?: boolean;
  variant?: "card" | "settled" | "site-detail";
  omitTestId?: boolean;
}) {
  const { t } = useLingui();
  const [expandedDetail, setExpandedDetail] = useState<string | null>(null);
  const expanded = expandedDetail === detail;
  const preview = neverCollapse ? null : askDetailPreview(detail, markdown);
  const shown = preview !== null && !expanded ? preview : detail;
  const testId = omitTestId ? undefined : "ask-detail";

  return (
    <>
      {markdown ? (
        <div
          data-testid={testId}
          dir={detailDirection}
          className="mt-3 break-words text-body-lg leading-[1.5] text-foreground"
        >
          <ChatMarkdown>{shown}</ChatMarkdown>
        </div>
      ) : (
        <pre
          data-testid={testId}
          dir={detailDirection}
          className={detailPreClassName(variant, detailFormat, compact)}
        >
          {shown}
        </pre>
      )}
      {preview !== null ? (
        <button
          type="button"
          data-ask-detail-toggle=""
          aria-expanded={expanded}
          onClick={() => setExpandedDetail(expanded ? null : detail)}
          className={`${variant === "settled" ? "ms-5 " : ""}mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md py-0.5 text-label font-medium text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background`}
        >
          {expanded ? <ChevronUp aria-hidden size={13} /> : <ChevronDown aria-hidden size={13} />}
          {expanded ? t`Show less` : t`Show all`}
        </button>
      ) : null}
    </>
  );
}
