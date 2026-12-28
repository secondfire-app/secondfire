import { Trans } from "@lingui/react/macro";
import { pilotSite } from "@secondfire/contracts";
import { pilotSitesLabel } from "@secondfire/i18n/secondfire-pilot-turn";
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { useSave, useSpaceQueries } from "../../../lib/query/query";

/** The sites that know Pilot from an earlier job for this person. One row, only when there is one. */
export function SecondfirePilotSites({ botId }: { botId: string }) {
  const [open, setOpen] = useState(false);
  const read = useSpaceQueries().pilot.signIns.queryOptions({ input: { botId } });
  const { data: sites } = useQuery(read);
  const leave = useSave({
    save: (site: string, rpc) => rpc.pilot.leave({ botId, site }),
    stale: [read.queryKey],
  });
  if (!sites?.length) return null;
  return (
    <>
      <button
        type="button"
        data-testid="pilot-sites"
        onClick={() => setOpen(true)}
        className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-sm text-start text-body outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {pilotSitesLabel()}
        <span className="flex items-center gap-1 text-muted-foreground">
          {sites.length}
          <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pilotSitesLabel()}</DialogTitle>
          </DialogHeader>
          <ul className="max-h-80 divide-y divide-border overflow-y-auto">
            {sites.map(({ site }) => (
              <li key={site} className="flex min-h-12 items-center justify-between gap-3">
                <span className="min-w-0 truncate" dir="ltr">
                  {pilotSite(site)}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={leave.pending}
                  onClick={() => leave.run(site)}
                >
                  <Trans>Sign out</Trans>
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
