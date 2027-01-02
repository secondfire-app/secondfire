import { useLingui } from "@lingui/react/macro";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@secondfire/ui-web";
import type { ReactNode, RefObject } from "react";
import { useRef } from "react";
import { Icon } from "../icons";

/** Lists and readers start on Close. An editor can instead start at its field. */
export function HomeDialog({
  className,
  title,
  testId,
  initialFocus,
  onClose,
  children,
}: {
  className: string;
  title: ReactNode;
  testId?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const closeButton = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        overlayClassName="look-dialog-veil"
        className={`look-dialog ${className}`}
        data-testid={testId}
        showCloseButton={false}
        initialFocus={initialFocus ?? closeButton}
      >
        <DialogHeader className="pr-7">
          <DialogTitle>{title}</DialogTitle>
          <button
            ref={closeButton}
            type="button"
            className="look-dialog-close"
            aria-label={t`Close`}
            title={t`Close`}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
