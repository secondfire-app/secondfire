import type { HomeResultCursor, HomeResultsQuery } from "@secondfire/contracts";
import {
  deadlineSignal,
  errorCode,
  isRetryableError,
  isTimeoutError,
  localTimezone,
  withAbort,
} from "@secondfire/core";
import { resultPages } from "@secondfire/core/secondfire-home";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useLookQueries } from "../look-reads";

export type Week = NonNullable<HomeResultsQuery["automations"]>;

/** Home reads the first page once. Only an open list asks for older rows. */
export function useResults(now: Date, enabled: boolean, automations?: Week) {
  const queries = useLookQueries();
  const timezone = localTimezone();
  return useInfiniteQuery({
    queryKey: [...queries.runs.homeResults.key(), timezone, now.toDateString(), automations],
    enabled,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    initialPageParam: undefined as HomeResultCursor | undefined,
    retry: (failures: number, error: Error) =>
      failures < 1 && !isTimeoutError(error) && isRetryableError(error),
    queryFn: async ({ pageParam, signal }) => {
      const deadline = deadlineSignal(30_000, signal);
      try {
        return await withAbort(
          queries.runs.homeResults.call(
            { timezone, before: pageParam, automations },
            { signal: deadline },
          ),
          deadline,
        );
      } catch (error) {
        const code = errorCode(error);
        if (code === "UNAUTHORIZED" || code === "FORBIDDEN" || code === "NOT_FOUND") return null;
        throw error;
      }
    },
    getNextPageParam: (last, pages) => (last?.day === pages[0]?.day ? last?.before : undefined),
    select: (data) => resultPages(data.pages),
  });
}

export type ResultRead = ReturnType<typeof useResults>;
