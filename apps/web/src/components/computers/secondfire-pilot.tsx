import { t } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { PilotStop } from "@secondfire/contracts";
import { sendStop, withLostStops } from "@secondfire/core";
import type { PilotMessage } from "@secondfire/i18n/secondfire-pilot";
import {
  computerRestartedText,
  pilotStartedText,
  pilotStopText,
  pilotUnconfirmedText,
  pilotUntoldText,
} from "@secondfire/i18n/secondfire-pilot";
import { Button, toast } from "@secondfire/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEffect, useEffectEvent } from "react";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { rpc as spaceRpc } from "../../lib/query/rpc";
import { refreshPilotReads } from "../../lib/query/secondfire-pilot-reads";
import { spaceChanged } from "../../lib/query/space-changes";
import { Notice } from "../Notice";

type PilotChat = { botId?: string; groupId?: string; sideThreadId?: string };

/** The toaster always uses its light theme's color for the second line, unreadable on dark. */
const secondLine = (description?: string) => ({
  description,
  descriptionClassName: "text-muted-foreground!",
});

/** Tells the person what Stop did, once the computers answered. */
export function showPilotStop(stop: PilotStop | undefined) {
  if (!stop || stop.state === "nothing") return;
  const { title, body } = pilotStopText(stop);
  (stop.state === "stopped" ? toast.success : toast.warning)(title, secondLine(body));
  if (stop.commandStarted) {
    const started = pilotStartedText();
    toast.warning(started.title, {
      ...secondLine(started.body),
      duration: Number.POSITIVE_INFINITY,
      cancel: { label: t`Close`, onClick: () => undefined },
    });
  }
  // The chat may now offer to restart a computer.
  void spaceChanged("runs");
}

export function showComputerRestarted(status: { temporaryFilesLost?: true }) {
  const { title, body } = computerRestartedText(status);
  (status.temporaryFilesLost ? toast.warning : toast.success)(title, secondLine(body));
}

const findStop = (rpc: Pick<typeof spaceRpc, "pilot">, chat: PilotChat) => (stopId: string) =>
  rpc.pilot.stopped({ ...chat, stopId });

/** Stops a chat's work and says how it ended, with any earlier Stop whose answer was lost. */
export async function stopPilotChat(
  rpc: Pick<typeof spaceRpc, "threads" | "pilot">,
  chat: PilotChat,
  runId?: string,
) {
  const { pilotStop } = await sendStop(chat, (stopId) =>
    runId === undefined
      ? rpc.threads.stop({ ...chat, stopId })
      : rpc.threads.stopRun({ ...chat, runId, stopId }),
  );
  showPilotStop(await withLostStops(chat, findStop(rpc, chat), pilotStop));
}

/** Only a restart settles a Stop the computer never confirmed. */
export function PilotRestart({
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
      showComputerRestarted(status);
      return spaceChanged("runs");
    },
  });
  return (
    <PilotWarning
      {...pilotUnconfirmedText(name)}
      action={restart.pending ? <Trans>Restarting…</Trans> : <Trans>Restart computer</Trans>}
      pending={restart.pending}
      onAction={() => restart.run()}
    />
  );
}

/** Pilot is on, and its models would now reach someone nobody accepted. */
export function PilotUntold({
  botId,
  name,
  manager,
  receivers,
}: {
  botId: string;
  name: string;
  manager: boolean;
  receivers: Parameters<typeof pilotUntoldText>[1];
}) {
  const { t } = useLingui();
  const client = useQueryClient();
  const allow = useSave({
    save: (_, rpc) =>
      rpc.pilot.set({ botId, on: true, receivers: receivers.map(({ key }) => key) }),
    failed: t`Could not change Pilot`,
    onSaved: () => refreshPilotReads(client),
    onFailed: () => refreshPilotReads(client),
  });
  const text = pilotUntoldText(name, receivers, manager);
  if (!text) return null;
  return (
    <PilotWarning
      {...text}
      action={manager ? <Trans>Allow</Trans> : null}
      pending={allow.pending}
      onAction={() => allow.run()}
    />
  );
}

function PilotWarning({
  title,
  body,
  action,
  pending,
  onAction,
}: PilotMessage & { action: ReactNode; pending: boolean; onAction: () => void }) {
  return (
    <Notice tone="warning">
      <span className="block font-medium">{title}</span>
      {body}{" "}
      {action ? (
        <Button
          variant="link"
          className="h-auto p-0 underline"
          disabled={pending}
          onClick={onAction}
        >
          {action}
        </Button>
      ) : null}
    </Notice>
  );
}

/** Above the message box: a computer that has not confirmed a Stop, or a provider to accept. */
export function SecondfirePilotNotice({ chat }: { chat: PilotChat }) {
  const { data, dataUpdatedAt } = useQuery({
    ...useSpaceQueries().pilot.chat.queryOptions({ input: chat }),
    enabled: Boolean(chat.botId || chat.groupId),
  });
  // The server answers again: how a Stop whose answer was lost ended.
  const recover = useEffectEvent(async () =>
    showPilotStop(await withLostStops(chat, findStop(spaceRpc, chat))),
  );
  useEffect(() => {
    if (dataUpdatedAt) void recover();
  }, [dataUpdatedAt]);
  if (!data?.unconfirmed.length && !data?.untold.length) return null;
  return (
    <div className="relative z-30 flex flex-col gap-2 px-3 pb-2 md:px-[max(1.5rem,calc((100%_-_60rem)/2))]">
      {data.unconfirmed.map((computer) => (
        // Messages scroll behind the notice.
        <div key={computer.computerId} className="pointer-events-auto rounded-xl bg-background">
          <PilotRestart {...computer} />
        </div>
      ))}
      {data.untold.map((bot) => (
        <div key={bot.botId} className="pointer-events-auto rounded-xl bg-background">
          <PilotUntold {...bot} />
        </div>
      ))}
    </div>
  );
}
