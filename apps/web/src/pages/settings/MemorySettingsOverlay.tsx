import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Dialog, DialogClose, DialogContent, DialogTitle } from "@rakazo/ui-web";
import { XIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { SETTINGS_CONTENT_WIDTH } from "../../components/settings/SettingsRows";
import { SpaceMemorySection } from "../space/KnowledgeSection";

export function MemorySettingsOverlay({
  onClose,
  embedded = false,
  sheetsEnabled = false,
}: {
  onClose: () => void;
  embedded?: boolean;
  sheetsEnabled?: boolean;
}) {
  const navigate = useNavigate();
  const { t } = useLingui();

  const body = (
    <>
      {!embedded ? (
        <div className="flex items-start justify-between px-6 pt-6 sm:px-8 sm:pt-7">
          <div>
            <DialogTitle className="text-heading2 font-medium text-foreground">
              <Trans>Notes and rules</Trans>
            </DialogTitle>
          </div>
          <DialogClose
            aria-label={t`Close memory settings`}
            render={<Button variant="ghost" size="icon-sm" />}
          >
            <XIcon />
          </DialogClose>
        </div>
      ) : null}

      <div className="rk-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6 pt-6 sm:px-8 sm:pb-8">
        <div className={`space-y-5 ${SETTINGS_CONTENT_WIDTH}`}>
          {sheetsEnabled ? (
            <Button
              variant="outline"
              onClick={() => {
                onClose();
                navigate("/app/memory");
              }}
            >
              <Trans>Open memory sheets</Trans>
            </Button>
          ) : null}
          <SpaceMemorySection />
        </div>
      </div>
    </>
  );

  if (embedded) {
    return (
      <div data-testid="memory-settings" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {body}
      </div>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[min(760px,calc(100%-2rem))] w-[560px] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-h-[min(760px,calc(100%-5rem))] sm:max-w-[calc(100%-5rem)]"
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}
