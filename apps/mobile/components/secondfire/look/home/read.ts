import { useMinute } from "@secondfire/chat-ui/hooks";
import { ROUTINE_MENTION_BATCH_MAX } from "@secondfire/contracts";
import {
  homeDay,
  homeJobs,
  homeStarts,
  isOpening,
  needsYou,
} from "@secondfire/core/secondfire-home";
import { cardInDay, jobTitle } from "@secondfire/i18n/secondfire-home";
import { useIsFocused } from "expo-router";
import { useState, useSyncExternalStore } from "react";
import { selectedSpaceId, subscribeSpaceSelection } from "../../../../lib/api/api";
import { useSpaceChanges } from "../../../../lib/api/roster-signals";
import { useAppForeground } from "../../../../lib/platform/app-foreground";
import {
  assertSpaceScope,
  refreshRpcQueriesAfterInFlight,
  rpcQuery,
} from "../../../../lib/query/query";
import { useScreenQuery } from "../../../../lib/query/screen-query";
import { requestPreview } from "./request-words";
import { phoneRequests } from "./requests";
import type { PhoneInbox } from "./tabs";

const timeout = { timeoutMs: 30_000 };
const refreshJobs = () => refreshRpcQueriesAfterInFlight("runs/list");
const refreshRoutines = () => refreshRpcQueriesAfterInFlight("routines/listForMentions");

/** Read the same pages as Home on the web under the active session and Space. */
export function usePhoneDay(inbox: PhoneInbox) {
  const { me, bots, groups } = inbox;
  const selected = useSyncExternalStore(subscribeSpaceSelection, selectedSpaceId);
  const focused = useIsFocused();
  const awake = useAppForeground();
  const ready = !!me && (!selected || selected === me.spaceId);
  const enabled = ready && focused && awake;
  const now = useMinute(enabled);
  const cardPage = ready && !!me.labsAvailable?.includes("dashboard");
  const cards = useScreenQuery(phoneRequests(), { enabled: enabled && cardPage });
  const active = useScreenQuery(
    rpcQuery("runs/list", { filter: "active", home: true }, undefined, timeout),
    { enabled },
  );
  const recent = useScreenQuery(
    rpcQuery("runs/list", { filter: "recent", home: true }, undefined, timeout),
    { enabled },
  );
  const botIds = bots.map((bot) => bot.id).sort();
  const list = useScreenQuery(
    {
      ...rpcQuery("routines/listForMentions", { botIds }),
      queryFn: async (context) => {
        assertSpaceScope(context.queryKey);
        const pages = [];
        for (let i = 0; i < botIds.length; i += ROUTINE_MENTION_BATCH_MAX) {
          const read = rpcQuery(
            "routines/listForMentions",
            { botIds: botIds.slice(i, i + ROUTINE_MENTION_BATCH_MAX) },
            undefined,
            timeout,
          );
          pages.push(read.queryFn(context));
        }
        const parts = await Promise.all(pages);
        assertSpaceScope(context.queryKey);
        return parts.flat();
      },
    },
    { enabled: enabled && botIds.length > 0 },
  );
  useSpaceChanges("runs", refreshJobs, enabled, { onForeground: false });
  useSpaceChanges("routines", refreshRoutines, enabled, { onForeground: false });
  useSpaceChanges(
    "capabilities",
    () => {
      void refreshJobs();
      void refreshRoutines();
      if (cardPage) void refreshRpcQueriesAfterInFlight("dashboard/list");
    },
    enabled,
    { onForeground: false },
  );

  const routines = list.isError ? [] : (list.data ?? []);
  const needs = cardPage && !cards.isError && cards.data ? needsYou(cards.data) : null;
  const jobs = homeJobs({
    now,
    bots,
    groups,
    routines,
    active: active.isError ? [] : (active.data?.runs ?? []),
    recent: recent.isError ? [] : (recent.data?.runs ?? []),
  });
  const starts = homeStarts(routines, now);
  const day = homeDay({
    now,
    ...jobs,
    routines,
    starts: starts.today,
    cards: needs?.cards ?? [],
    cardTitle: (item) => requestPreview(item, cardInDay(item)),
    jobTitle,
  });
  const first =
    ready &&
    bots.length === 1 &&
    active.isSuccess &&
    recent.isSuccess &&
    (!cardPage || !!needs) &&
    !recent.data.runs.some((run) => run.botId === bots[0]?.id) &&
    !needs?.screens.length &&
    jobs.working.every((job) => job.run.trigger === "created") &&
    (needs?.cards.every(isOpening) ?? true);
  const failed =
    !!inbox.error ||
    !!inbox.loadFailure ||
    active.isError ||
    recent.isError ||
    (cardPage && cards.isError) ||
    (bots.length > 0 && list.isError);
  const [refreshing, setRefreshing] = useState(false);
  const retry = async () => {
    await Promise.all([
      inbox.refreshBots(),
      active.refetch(),
      recent.refetch(),
      cardPage && cards.refetch(),
      bots.length > 0 && list.refetch(),
    ]);
  };
  return {
    ready,
    first,
    now,
    needs,
    jobs,
    routines,
    starts,
    day,
    failed,
    retry,
    refreshing,
    refresh: () => {
      setRefreshing(true);
      return retry().finally(() => setRefreshing(false));
    },
    requestsLoading: cardPage && cards.isPending,
    workingKnown: active.isSuccess,
    jobsKnown: active.isSuccess && recent.isSuccess,
    routinesLoading: bots.length > 0 && list.isPending,
  };
}
export type PhoneDay = ReturnType<typeof usePhoneDay>;
