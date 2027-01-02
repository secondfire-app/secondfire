import type { SpaceNavigation } from "@secondfire/contracts";
import {
  deadlineSignal,
  errorCode,
  isRetryableError,
  isTimeoutError,
  withAbort,
} from "@secondfire/core";
import {
  companyBotCount,
  otherRequests,
  otherSpaces,
  visibleRequests,
} from "@secondfire/core/secondfire-home";
import { useQuery } from "@tanstack/react-query";
import type { SpaceQueries } from "../../lib/query/query";

/** Only the server decides which guest Spaces belong together. The roster independently
 * drops a removed Space at once. A changed membership gives the read a different cache key. */
export function useCompanyRequests(
  queries: SpaceQueries,
  enabled: boolean,
  roster?: SpaceNavigation,
  refetchOnMount: true | "always" = "always",
) {
  const others = roster ? otherSpaces(roster.current.id, roster.spaces) : [];
  const active = enabled && others.length > 0;
  const query = useQuery({
    queryKey: [
      ...queries.dashboard.companyRequests.key(),
      roster?.current.id,
      others.map(({ id }) => id).sort(),
    ],
    enabled: active,
    refetchOnMount,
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

  return {
    size: roster && companyBotCount(roster),
    ...visibleRequests(others, active, query),
    retry: () => void query.refetch(),
  };
}
