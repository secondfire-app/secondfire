import { Trans, useLingui } from "@lingui/react/macro";
import type { RpcOutput } from "@rakazo/contracts";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@rakazo/ui-web";
import { X } from "lucide-react";
import { ConsultantSecurity } from "./ConsultantSecurity";

export function ConsultantProfile({
  data,
  onClose,
}: {
  data?: RpcOutput<"consultant/profile">;
  onClose: () => void;
}) {
  const { t } = useLingui();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-black/32 supports-backdrop-filter:backdrop-blur-none"
        className="consultant-profile w-[440px] sm:max-w-[440px] rounded-[18px] p-6 gap-0 max-h-[calc(100dvh-32px)] overflow-y-auto"
      >
        {/* off-scale: the consultant design contract specifies an 18px profile title. */}
        <DialogTitle className="text-[18px] font-semibold pr-8">
          <Trans>Profile</Trans>
        </DialogTitle>
        <DialogClose
          aria-label={t`Close`}
          className="absolute right-[18px] top-[18px] grid size-8 place-items-center rounded-lg hover:bg-accent"
        >
          <X size={18} />
        </DialogClose>
        <dl className="consultant-profile-fields">
          <div>
            <dt>
              <Trans>Name</Trans>
            </dt>
            <dd>{data?.name || "—"}</dd>
          </div>
          <div>
            <dt>
              <Trans>Email</Trans>
            </dt>
            <dd>{data?.email || "—"}</dd>
          </div>
          <div>
            <dt>
              <Trans>Firm</Trans>
            </dt>
            <dd>{data?.firm || "—"}</dd>
          </div>
          <div>
            <dt>
              <Trans>Profession</Trans>
            </dt>
            <dd>{data?.profession || "—"}</dd>
          </div>
        </dl>
        <ConsultantSecurity />
      </DialogContent>
    </Dialog>
  );
}
