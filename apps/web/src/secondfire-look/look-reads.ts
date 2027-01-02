import type { HomeMail, Me, SpaceNavigation } from "@secondfire/contracts";
import {
  deadlineSignal,
  isRetryableError,
  isTimeoutError,
  refreshQueriesAfterInFlight,
  refreshQueriesAfterSignal,
  withAbort,
} from "@secondfire/core";
import { readHomeRequests } from "@secondfire/core/secondfire-home";
import type { QueryFilters, QueryFunctionContext } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { SpaceQueries } from "../lib/query/query";
import { queryClient, spaceQueries, useQueryUserId } from "../lib/query/query";
import { SPACE_SELECTED_EVENT, selectedSpaceId } from "../lib/query/rpc";

import { closeChangedScreen } from "./computer/close-screen";

function subscribeWindowSpaceId(listener: () => void) {
  window.addEventListener(SPACE_SELECTED_EVENT, listener);
  return () => window.removeEventListener(SPACE_SELECTED_EVENT, listener);
}

export function useWindowSpaceId(): string | null {
  return useSyncExternalStore(subscribeWindowSpaceId, selectedSpaceId);
}

export function useLookQueries(): SpaceQueries {
  return spaceQueries(useQueryUserId(), useWindowSpaceId());
}

/** Every Space with its bots and groups: one read, however many there are. */
export function rosterQuery(queries: SpaceQueries) {
  return queries.spaces.list.queryOptions({
    input: { avatarFiles: true, inbox: true },
  });
}

/** Home and a linked card share a query so every card on Home is also in the queue it opens. */
export function cardsQuery(queries: SpaceQueries) {
  return {
    ...queries.dashboard.list.queryOptions({
      input: { status: "pending", home: {} },
    }),
    // Surface a stalled page immediately. Other transient failures keep the usual single retry.
    retry: (failures: number, error: Error) =>
      failures < 1 && !isTimeoutError(error) && isRetryableError(error),
    queryFn: ({ signal }: QueryFunctionContext) =>
      readHomeRequests((before) => {
        // A slow connection gets the full allowance for each page, however long the list.
        const page = deadlineSignal(30_000, signal);
        const read = queries.dashboard.list.call(
          { status: "pending", home: { before } },
          { signal: page },
        );
        return withAbort(read, page);
      }),
  };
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
export function lookSignalled(
  queries: SpaceQueries,
  signal: string,
  chatOnly = false,
): Promise<void> | undefined {
  closeChangedScreen(queries, signal);
  const roster = signal === "roster" || signal === "organizations";
  // The proposal is immutable, but the viewer can lose access to its connected account.
  if (
    roster ||
    signal === "integrations" ||
    signal === "integrationInventory" ||
    signal === "capabilities"
  ) {
    void refreshQueriesAfterSignal<QueryFilters>(queryClient, {
      queryKey: queries.dashboard.homeMail.key(),
    });
    void refreshQueriesAfterSignal<QueryFilters>(queryClient, {
      queryKey: queries.dashboard.homeSources.key(),
    });
  }
  if (signal === "mail" || roster) {
    void refreshQueriesAfterSignal<QueryFilters>(queryClient, {
      queryKey: queries.mail.mailboxes.key(),
    });
  }
  if (roster || signal === "capabilities") {
    void refreshQueriesAfterSignal<QueryFilters>(queryClient, {
      queryKey: queries.phoneCalls.homeAvailable.key(),
    });
  }
  if (roster || signal === "meetingCalendar" || signal === "capabilities") {
    void refreshQueriesAfterSignal<QueryFilters>(queryClient, {
      queryKey: queries.meetingCalendar.status.key(),
    });
  }
  if (roster || signal === "collections" || signal === "meetings" || signal === "meetingCalendar") {
    void refreshQueriesAfterSignal<QueryFilters>(queryClient, {
      queryKey: queries.calendar.range.key(),
      predicate: (query) => query.meta?.homeAppointments === true,
    });
  }
  if (roster || signal === "runs" || signal === "routines") {
    void refreshQueriesAfterInFlight<QueryFilters>(queryClient, {
      queryKey: queries.runs.homeResults.key(),
    });
  }
  if (signal === "homeCalls") {
    return refreshQueriesAfterInFlight<QueryFilters>(queryClient, {
      queryKey: queries.phoneCalls.home.key(),
    });
  }
  // An access change or a refusal must supersede a request still in flight.
  if (roster || signal === "capabilities" || signal === "phoneBlocks") {
    void refreshQueriesAfterSignal<QueryFilters>(queryClient, {
      queryKey: queries.phoneCalls.home.key(),
    });
  }
  if (signal === "runs") {
    // A hold on another device changes the offer before the run itself resumes.
    void refreshQueriesAfterInFlight<QueryFilters>(queryClient, {
      queryKey: queries.dashboard.homeMail.key(),
      predicate: (query) =>
        !query.state.dataUpdatedAt || !!(query.state.data as HomeMail | null | undefined)?.account,
    });
  }
  if (signal === "runs" || (signal === "roster" && chatOnly)) {
    void refreshQueriesAfterInFlight<QueryFilters>(queryClient, {
      queryKey: queries.dashboard.companyRequests.key(),
    });
  } else if (roster || signal === "capabilities") {
    // Drop cached titles as well as in-flight pages before reading with the new access.
    void queryClient.resetQueries({ queryKey: queries.dashboard.companyRequests.key() });
  }
  if (!roster && signal !== "runs") return;
  // Finish all pages before catching up. Restarting on every run change can starve the count.
  const cards = refreshQueriesAfterInFlight<QueryFilters>(queryClient, {
    queryKey: cardsQuery(queries).queryKey,
    exact: true,
  });
  if (!roster) return cards;
  // A membership change can also revoke access to an existing request.
  const spaces = refreshQueriesAfterSignal<QueryFilters>(queryClient, {
    queryKey: rosterQuery(queries).queryKey,
    exact: true,
  });
  return Promise.all([cards, spaces]).then(() => undefined);
}
