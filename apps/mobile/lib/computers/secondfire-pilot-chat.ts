import { t } from "@lingui/core/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { PilotStop } from "@rakazo/contracts";
import { computerRestartedText, pilotStopText } from "@rakazo/i18n/secondfire-pilot";
import { useState } from "react";
import { useSpaceChanges } from "../api/roster-signals";
import { errorText } from "../api/user-error";
import { refreshRpcQueriesAfterInFlight, rpcQuery, useSave } from "../query/query";
import { useScreenQuery } from "../query/screen-query";
import { COMPUTER_LIFECYCLE_TIMEOUT_MS } from "./computer";

export type PilotChat = { botId?: string; groupId?: string; sideThreadId?: string };
/** Shows a message over the screen, as `Alert.alert` does. */
type Tell = (title: string, message?: string) => void;

/** Pilot in one chat: whether it works, how the last Stop ended, and the computers to restart. */
export function usePilotChat(chat: PilotChat, focused: boolean, tell: Tell) {
  const [outcome, setOutcome] = useState<PilotStop | null>(null);
  const enabled = focused && Boolean(chat.botId || chat.groupId);
  const read = rpcQuery("pilot/chat", chat);
  const { data, refetch } = useScreenQuery(read, { enabled });
  useSpaceChanges("runs", refetch, enabled);
  const stop = useSave({
    save: (_, send) => send("threads/stop", chat, { timeoutMs: COMPUTER_LIFECYCLE_TIMEOUT_MS }),
    stale: [read.queryKey],
    onSaved: ({ pilotStop }) =>
      setOutcome(pilotStop && pilotStop.state !== "nothing" ? pilotStop : null),
    onFailed: (error) => tell(t`Failed to stop`, errorText(error)),
  });
  useTimeout(() => setOutcome(null), outcome ? 8_000 : null, outcome);

  const working = data?.working ?? false;
  const unconfirmed = data?.unconfirmed ?? [];
  // The notice of an unconfirmed computer says more than the outcome.
  const ended = !working && outcome && !unconfirmed.length ? pilotStopText(outcome) : null;
  return { working, unconfirmed, ended, stop };
}

/** Only a restart settles a Stop the computer never confirmed. */
export function usePilotRestart(tell: Tell) {
  return useSave({
    save: (computer: { botId: string; computerId: string }, send) =>
      send(
        "computer/restart",
        { botId: computer.botId, expectedComputerId: computer.computerId },
        { timeoutMs: COMPUTER_LIFECYCLE_TIMEOUT_MS },
      ),
    onSaved: async (status) => {
      tell(computerRestartedText(status));
      await Promise.all([
        refreshRpcQueriesAfterInFlight("pilot/get"),
        refreshRpcQueriesAfterInFlight("pilot/chat"),
      ]);
    },
    onFailed: (error) => tell(t`Could not restart computer`, errorText(error)),
  });
}
