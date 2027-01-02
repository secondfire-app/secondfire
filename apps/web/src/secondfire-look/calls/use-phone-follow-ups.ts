import {
  deadlineSignal,
  errorCode,
  isRetryableError,
  isTimeoutError,
  withAbort,
} from "@secondfire/core";
import { readPhoneFollowUps } from "@secondfire/core/secondfire-home";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { isHomeAddress } from "../look-address";
import { useLookQueries } from "../look-reads";

/** Home already reads the cards. Elsewhere ask only whether this member can open them. */
export function useVoiceSettingsOnly(botCount: number | undefined) {
  const { pathname, search } = useLocation();
  const onHome = isHomeAddress(pathname, new URLSearchParams(search)) && botCount !== 0;
  const queries = useLookQueries();
  const calls = usePhoneFollowUps(false);
  const access = useQuery({
    ...queries.phoneCalls.homeAvailable.queryOptions(),
    enabled: !onHome,
    refetchOnMount: true,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  // While the answer is unknown, the calls page can show its own loading or retry state.
  return onHome ? calls.data === null : access.data === false;
}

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
