import { useLingui } from "@lingui/react/macro";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@secondfire/ui-web";
import type { ReactNode } from "react";
import { useRef } from "react";
import { Icon } from "../icons";

/** Keep focus on the same close control for a list of links and for a document reader. */
export function HomeDialog({
  className,
  title,
  testId,
  onClose,
  children,
}: {
  className: string;
  title: ReactNode;
  testId?: string;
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
        initialFocus={closeButton}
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
