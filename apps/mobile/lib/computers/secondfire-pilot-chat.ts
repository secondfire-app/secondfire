import { t } from "@lingui/core/macro";
import { useTimeout } from "@secondfire/chat-ui/hooks";
import type { PilotReceiver, PilotStop } from "@secondfire/contracts";
import { sendStop, withLostStops } from "@secondfire/core";
import type { PilotMessage } from "@secondfire/i18n/secondfire-pilot";
import { computerRestartedText, pilotStopText } from "@secondfire/i18n/secondfire-pilot";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { rpc } from "../api/api";
import { useSpaceChanges } from "../api/roster-signals";
import { errorText } from "../api/user-error";
import { refreshRpcQueriesAfterInFlight, rpcQuery, useSave } from "../query/query";
import { useScreenQuery } from "../query/screen-query";
import { COMPUTER_LIFECYCLE_TIMEOUT_MS } from "./computer";
import { setPilotStarted, usePilotStarted } from "./secondfire-pilot-started";

export type PilotChat = { botId?: string; groupId?: string; sideThreadId?: string };
/** The computer's screen, which can stop the work of the chat it was opened from. */
export const computerRoute = (
  botId: string,
  name: string,
  { groupId, sideThreadId }: Omit<PilotChat, "botId">,
) => ({
  pathname: "/computer" as const,
  params: { botId, name, ...(groupId ? { groupId } : sideThreadId && { sideThreadId }) },
});

/** Shows a message over the screen, as `Alert.alert` does. */
type Tell = (title: string, message?: string) => void;

const lifecycle = { timeoutMs: COMPUTER_LIFECYCLE_TIMEOUT_MS };
const refreshPilot = () =>
  Promise.all([
    refreshRpcQueriesAfterInFlight("pilot/get"),
    refreshRpcQueriesAfterInFlight("pilot/chat"),
  ]);

/** Pilot in one chat: whether it works, how the last Stop ended, and what waits for the person. */
export function usePilotChat(chat: PilotChat, focused: boolean, tell: Tell) {
  const [outcome, setOutcome] = useState<PilotStop | null>(null);
  const started = usePilotStarted(chat);
  const enabled = focused && Boolean(chat.botId || chat.groupId);
  const read = rpcQuery("pilot/chat", chat);
  const { data, dataUpdatedAt, refetch } = useScreenQuery(read, { enabled });
  useSpaceChanges("runs", refetch, enabled);
  /** How the lost Stops of this chat ended, with the one just answered. */
  const settle = async (send: typeof rpc, answered?: PilotStop) => {
    const stop = await withLostStops(
      chat,
      (stopId) => send("pilot/stopped", { ...chat, stopId }, lifecycle),
      answered,
    );
    if (stop?.commandStarted) setPilotStarted(chat, true);
    return stop && stop.state !== "nothing" ? stop : null;
  };
  // The server answers again: a Stop whose answer was lost tells how it ended.
  const recover = useEffectEvent(async () => {
    const stop = await settle(rpc);
    if (stop) setOutcome(stop);
  });
  useEffect(() => {
    if (enabled && dataUpdatedAt) void recover();
  }, [enabled, dataUpdatedAt]);
  const stop = useSave({
    save: async (_, send) => {
      const { pilotStop } = await sendStop(chat, (stopId) =>
        send("threads/stop", { ...chat, stopId }, lifecycle),
      );
      return settle(send as typeof rpc, pilotStop);
    },
    stale: [read.queryKey],
    onSaved: setOutcome,
    onFailed: (error) => tell(t`Failed to stop`, errorText(error)),
  });
  useTimeout(() => setOutcome(null), outcome ? 8_000 : null, outcome);

  const working = data?.working ?? false;
  const unconfirmed = data?.unconfirmed ?? [];
  // The notice of an unconfirmed computer says more than the outcome.
  const ended = !working && outcome && !unconfirmed.length ? pilotStopText(outcome) : null;
  return {
    working,
    unconfirmed,
    untold: data?.untold ?? [],
    ended,
    started,
    closeStarted: () => setPilotStarted(chat, false),
    stop,
  };
}

/** Says each message that was not on the screen a moment ago, once. */
export function useAnnouncements(
  messages: Array<PilotMessage | null>,
  announce: (message: string) => void,
) {
  const said = useRef<string[]>([]);
  const now = messages.flatMap((message) =>
    message ? [[message.title, message.body].filter(Boolean).join(". ")] : [],
  );
  const speak = useEffectEvent(() => {
    const fresh = now.filter((text) => !said.current.includes(text));
    said.current = now;
    if (fresh.length) announce(fresh.join(". "));
  });
  useEffect(() => speak(), [now.join("\n")]);
}

/** Only a restart settles a Stop the computer never confirmed. */
export function usePilotRestart(tell: Tell) {
  return useSave({
    save: (computer: { botId: string; computerId: string }, send) =>
      send(
        "computer/restart",
        { botId: computer.botId, expectedComputerId: computer.computerId },
        lifecycle,
      ),
    onSaved: async (status) => {
      const { title, body } = computerRestartedText(status);
      tell(title, body);
      await refreshPilot();
    },
    onFailed: (error) => tell(t`Could not restart computer`, errorText(error)),
  });
}

/** Accepts, while Pilot is on, whoever else its models would send the screen to. */
export function usePilotAllow(tell: Tell) {
  return useSave({
    save: ({ botId, receivers }: { botId: string; receivers: PilotReceiver[] }, send) =>
      send("pilot/set", { botId, on: true, receivers: receivers.map(({ key }) => key) }, lifecycle),
    onSaved: refreshPilot,
    onFailed: (error) => {
      tell(t`Could not change Pilot`, errorText(error));
      return refreshPilot();
    },
  });
}
