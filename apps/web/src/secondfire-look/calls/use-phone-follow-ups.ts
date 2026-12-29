import {
  deadlineSignal,
  errorCode,
  isRetryableError,
  isTimeoutError,
  withAbort,
} from "@secondfire/core";
import { readPhoneFollowUps } from "@secondfire/core/secondfire-home";
import { useQuery } from "@tanstack/react-query";
import { useLookQueries } from "../look-reads";

export function usePhoneFollowUps(enabled: boolean) {
  const queries = useLookQueries();
  return useQuery({
    queryKey: [...queries.phoneCalls.home.key(), "all"],
    enabled,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    retry: (failures: number, error: Error) =>
      failures < 1 && !isTimeoutError(error) && isRetryableError(error),
    queryFn: ({ signal }) =>
      readPhoneFollowUps(async (before) => {
        const deadline = deadlineSignal(30_000, signal);
        try {
          return await withAbort(
            queries.phoneCalls.home.call({ before }, { signal: deadline }),
            deadline,
          );
        } catch (error) {
          const code = errorCode(error);
          if (code === "UNAUTHORIZED" || code === "FORBIDDEN" || code === "NOT_FOUND") return null;
          throw error;
        }
      }),
  });
}
