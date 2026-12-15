import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Eye } from "lucide-react";

export function PreviewStatus() {
  return (
    <span className="hidden shrink-0 items-center gap-1.5 text-body-sm text-muted-foreground sm:flex">
      <Eye size={15} aria-hidden />
      <Trans>Preview</Trans>
    </span>
  );
}

// Clicking the picture highlights the explicit control action without moving focus to it.
// A subsequent Enter or Space meant for the remote desktop must not take control.
export function PreviewSurface() {
  return (
    <div
      role="img"
      aria-label={t`Bot screen preview`}
      title={t`Take control`}
      tabIndex={-1}
      data-computer-preview=""
      className="absolute inset-0 cursor-not-allowed outline-none"
    />
  );
}
