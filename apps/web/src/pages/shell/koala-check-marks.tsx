import { Check, X } from "lucide-react";
import type { KoalaCheckRowStatus } from "./koala-check-format";

/**
 * Koala fork: the outcome marks tell results apart by shape, never by color. Only "not
 * respected" is filled, so it stands out in both themes with the same tokens.
 */
export function KoalaCheckMark({ status }: { status: KoalaCheckRowStatus }) {
  return (
    <span
      aria-hidden="true"
      data-koala-check-mark={status}
      className="grid size-5 shrink-0 place-items-center"
    >
      {status === "failed" ? (
        <span className="grid size-[18px] place-items-center rounded-full bg-foreground text-background">
          <X size={12} strokeWidth={2.6} />
        </span>
      ) : status === "passed" ? (
        <Check size={16} strokeWidth={1.8} className="text-muted-foreground" />
      ) : status === "running" ? (
        <svg
          viewBox="0 0 20 20"
          className="size-4 animate-spin text-foreground [animation-duration:1s]"
        >
          <path
            d="M10 2.5a7.5 7.5 0 1 1-7.5 7.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      ) : status === "queued" ? (
        <span className="size-1.5 rounded-full bg-foreground/50" />
      ) : (
        <svg viewBox="0 0 20 20" className="size-4 text-foreground/50">
          <circle
            cx="10"
            cy="10"
            r="7.25"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="2.4 2.4"
          />
        </svg>
      )}
    </span>
  );
}
