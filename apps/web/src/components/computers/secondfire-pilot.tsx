import { Trans, useLingui } from "@lingui/react/macro";
import type { PilotStop } from "@rakazo/contracts";
import {
  computerRestartedText,
  pilotStopText,
  pilotUnconfirmedText,
} from "@rakazo/i18n/secondfire-pilot";
import { Button, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
import { Notice } from "../Notice";

/** Tells the person what Stop did, once the computers answered. */
export function showPilotStop(stop: PilotStop | undefined) {
  if (!stop || stop.state === "nothing") return;
  const clean = stop.state === "stopped" && !stop.commandStarted;
  (clean ? toast.success : toast.warning)(pilotStopText(stop));
  // The chat may now offer to restart a computer.
  void spaceChanged("runs");
}

/** Only a restart settles a Stop the computer never confirmed. */
function PilotRestart({
  botId,
  name,
  computerId,
}: {
  botId: string;
  name: string;
  computerId: string;
}) {
  const { t } = useLingui();
  const restart = useSave({
    save: (_, rpc) => rpc.computer.restart({ botId, expectedComputerId: computerId }),
    failed: t`Could not restart computer`,
    onSaved: (status) => {
      (status.temporaryFilesLost ? toast.warning : toast.success)(computerRestartedText(status));
      return spaceChanged("runs");
    },
  });
  return (
    // Messages scroll behind the notice.
    <div className="pointer-events-auto rounded-xl bg-background">
      <Notice tone="warning">
        {pilotUnconfirmedText(name)}{" "}
        <Button
          variant="link"
          className="h-auto p-0 underline"
          disabled={restart.pending}
          onClick={() => restart.run()}
        >
          {restart.pending ? <Trans>Restarting…</Trans> : <Trans>Restart computer</Trans>}
        </Button>
      </Notice>
    </div>
  );
}

/** Above the message box, while a computer of this chat has not confirmed a Stop. */
export function SecondfirePilotNotice({
  chat,
}: {
  chat: { botId?: string; groupId?: string; sideThreadId?: string };
}) {
  const { data } = useQuery({
    ...useSpaceQueries().pilot.chat.queryOptions({ input: chat }),
    enabled: Boolean(chat.botId || chat.groupId),
  });
  if (!data?.unconfirmed.length) return null;
  return (
    <div className="relative z-30 flex flex-col gap-2 px-3 pb-2 md:px-[max(1.5rem,calc((100%_-_60rem)/2))]">
      {data.unconfirmed.map((computer) => (
        <PilotRestart key={computer.computerId} {...computer} />
      ))}
    </div>
  );
}
