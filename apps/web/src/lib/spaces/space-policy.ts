import { memberLimits } from "@secondfire/contracts";
import { useQuery } from "@tanstack/react-query";
import { useWebAliasRestricted } from "../auth/secondfire-web-alias-ui"; // SECONDFIRE: web-alias-access
import { spaceQueries, useQueryUserId, useSpaceQueries } from "../query/query";

/** What a Space's policy keeps this member from doing: the bound Space's unless one is named. */
export function useMemberLimits(spaceId?: string | null) {
  const bound = useSpaceQueries();
  const userId = useQueryUserId();
  const queries = spaceId ? spaceQueries(userId, spaceId) : bound;
  const limits = memberLimits(useQuery(queries.spacePolicy.get.queryOptions()).data);
  // SECONDFIRE: web-alias-access
  return useWebAliasRestricted() ? { ...limits, botsLocked: true } : limits;
}
