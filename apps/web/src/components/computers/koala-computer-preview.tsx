import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Eye } from "lucide-react";

export function PreviewStatus({ thumbnail = false }: { thumbnail?: boolean }) {
  return (
    <span
      className={
        thumbnail
          ? "pointer-events-none absolute start-2 top-2 inline-flex items-center gap-1.5 rounded-lg bg-background px-2 py-1 text-caption text-foreground shadow-sm"
          : "inline-flex shrink-0 items-center gap-1.5 text-body-sm text-muted-foreground"
      }
    >
      <Eye size={15} aria-hidden />
      <Trans>Preview only</Trans>
    </span>
  );
}

// A subsequent Enter or Space meant for the remote desktop must not take control.
export function PreviewSurface({ onHint }: { onHint: () => void }) {
  return (
    <div
      role="img"
      aria-label={t`Bot screen preview`}
      tabIndex={-1}
      data-computer-preview=""
      onPointerDown={onHint}
      className="absolute inset-0 cursor-default outline-none"
    />
  );
}
