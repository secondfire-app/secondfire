import type { Bot, Me, SpaceNavigation } from "@secondfire/contracts";
import { refreshQueriesAfterSignal } from "@secondfire/core";
import { waitsFor } from "@secondfire/core/secondfire-home";
import type { QueryFilters } from "@tanstack/react-query";
import { useQueries } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { SpaceQueries } from "../lib/query/query";
import { queryClient, spaceQueries, useQueryUserId } from "../lib/query/query";
import { SPACE_SELECTED_EVENT, selectedSpaceId } from "../lib/query/rpc";

/**
 * The Space this window shows. The selection is shared by every tab, so the first answer stays
 * until this window itself changes Space: another tab must not swap what is under the bar's name.
 */
let windowSpaceId: string | null | undefined;
let readers = 0;

function readWindowSpaceId(): string | null {
  if (windowSpaceId === undefined) windowSpaceId = selectedSpaceId();
  return windowSpaceId;
}

function subscribeWindowSpaceId(listener: () => void) {
  const selected = () => {
    windowSpaceId = selectedSpaceId();
    listener();
  };
  readers += 1;
  window.addEventListener(SPACE_SELECTED_EVENT, selected);
  return () => {
    readers -= 1;
    window.removeEventListener(SPACE_SELECTED_EVENT, selected);
    // With nobody listening, the next answer has to be read again.
    if (readers === 0) windowSpaceId = undefined;
  };
}

export function useWindowSpaceId(): string | null {
  return useSyncExternalStore(subscribeWindowSpaceId, readWindowSpaceId);
}

export function useLookQueries(): SpaceQueries {
  return spaceQueries(useQueryUserId(), useWindowSpaceId());
}

/** Every Space with its bots and groups: one read, however many there are. */
export function rosterQuery(queries: SpaceQueries) {
  return queries.spaces.list.queryOptions({ input: { avatarFiles: true, inbox: true } });
}

/** What waits in the Space on screen: the card page's own first read, so it opens already filled. */
export function cardsQuery(queries: SpaceQueries) {
  return queries.dashboard.list.queryOptions({ input: { status: "pending" } });
}

/**
 * The bots that stopped at a screen and need this person to take over. In a chat others share too,
 * only the chat itself says whom the bot asked, so those chats are read, and no other.
 */
export function useBotsAtScreen(queries: SpaceQueries, roster: SpaceNavigation | undefined): Bot[] {
  const space = roster?.spaces.find(({ id }) => id === roster.current.id);
  const stopped =
    roster?.current.bots.filter((bot) => bot.threadStatus === "waiting_takeover") ?? [];
  const chats = useQueries({
    queries: stopped.map((bot) => ({
      ...queries.threads.get.queryOptions({ input: { botId: bot.id } }),
      enabled: waitsFor(bot, space) === "someone",
      // What the chat said last time was about another request.
      refetchOnMount: "always" as const,
    })),
  });
  return stopped.filter(
    (bot, index) =>
      waitsFor(bot, space) === "you" || chats[index]?.data?.computer?.takeoverRequested === true,
  );
}

/** Writes a change into the roster already read, as the chats do with their own copy. */
export function updateRoster(
  queries: SpaceQueries,
  update: (roster: SpaceNavigation) => SpaceNavigation,
) {
  queryClient.setQueryData(rosterQuery(queries).queryKey, (roster) => roster && update(roster));
}

/** Writes a change into the account already read, as the chats do with their own copy. */
export function updateMe(
  queries: SpaceQueries,
  update: (me: Me | undefined) => Me | null | undefined,
) {
  queryClient.setQueryData(queries.me.queryKey(), (me) => update(me) ?? me);
}

/** Reads again what a server signal says may have changed in the frame and on Home. */
export function lookSignalled(queries: SpaceQueries, signal: string): Promise<void> | undefined {
  const queryKey =
    signal === "roster" || signal === "organizations"
      ? rosterQuery(queries).queryKey
      : signal === "runs"
        ? cardsQuery(queries).queryKey
        : null;
  return queryKey
    ? refreshQueriesAfterSignal<QueryFilters>(queryClient, { queryKey, exact: true })
    : undefined;
}
