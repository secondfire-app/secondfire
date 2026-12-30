import type { SpaceNavigation } from "@secondfire/contracts";
import {
  deadlineSignal,
  errorCode,
  isRetryableError,
  isTimeoutError,
  withAbort,
} from "@secondfire/core";
import type { OtherRequest } from "@secondfire/core/secondfire-home";
import { otherRequests } from "@secondfire/core/secondfire-home";
import { useQuery } from "@tanstack/react-query";
import type { SpaceQueries } from "../../lib/query/query";

const empty: OtherRequest[] = [];

/** The small layout belongs to a small company, not a narrow selection of its bots.
 * Guest memberships without a known company cannot be combined here. */
export function companyBotCount({ current, spaces }: SpaceNavigation) {
  const local = current.bots.length;
  const here = spaces.find((space) => space.id === current.id);
  if (!here?.inboxOrganizationId || here.paused) return local;
  return spaces.reduce(
    (total, space) =>
      space.id !== current.id &&
      !space.paused &&
      space.inboxOrganizationId === here.inboxOrganizationId
        ? total + space.bots.length
        : total,
    local,
  );
}

/** Only the server decides which guest Spaces belong together. The roster independently
 * drops a removed Space at once. A changed membership gives the read a different cache key. */
export function useCompanyRequests(
  queries: SpaceQueries,
  enabled: boolean,
  roster?: SpaceNavigation,
) {
  const here = roster?.spaces.find(({ id }) => id === roster.current.id);
  const others =
    roster?.spaces.filter(
      (space) =>
        space.id !== here?.id &&
        !space.paused &&
        (!here?.inboxOrganizationId ||
          !space.inboxOrganizationId ||
          here.inboxOrganizationId === space.inboxOrganizationId),
    ) ?? [];
  const active = enabled && !!here && !here.paused && others.length > 0;
  const query = useQuery({
    queryKey: [
      ...queries.dashboard.companyRequests.key(),
      here?.id,
      others.map(({ id }) => id).sort(),
    ],
    enabled: active,
    retry: (failures, error) => failures < 1 && !isTimeoutError(error) && isRetryableError(error),
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    queryFn: ({ signal }) =>
      otherRequests(async (cursor) => {
        const page = deadlineSignal(30_000, signal);
        try {
          return await withAbort(
            queries.dashboard.companyRequests.call({ cursor }, { signal: page }),
            page,
          );
        } catch (error) {
          const code = errorCode(error);
          if (code === "UNAUTHORIZED" || code === "FORBIDDEN" || code === "NOT_FOUND") return null;
          throw error;
        }
      }),
  });

  const allowed = new Map(others.map((space) => [space.id, space]));
  const links =
    active && !query.isError && query.data
      ? query.data.filter((link) => allowed.has(link.spaceId))
      : empty;
  const pending = active && query.isPending && query.fetchStatus !== "paused";
  const failed =
    active && !pending && (query.isError || !query.data || links.length !== query.data.length);
  return {
    size: roster && companyBotCount(roster),
    links,
    allowed,
    pending,
    failed,
    retry: () => void query.refetch(),
  };
}
