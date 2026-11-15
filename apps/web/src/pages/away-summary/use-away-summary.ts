import { useQuery } from "@tanstack/react-query";
import type { SpaceQueries } from "../../lib/query";
import { queryClient } from "../../lib/query";
import type { RpcClient } from "../../lib/rpc";

/** Personal, space-scoped cache; refresh while open and when the person returns. */
export function useAwaySummary(rpc: RpcClient, queries: SpaceQueries, enabled: boolean) {
  const options = queries.awaySummary.get.queryOptions();
  const query = useQuery({
    ...options,
    enabled,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
  return {
    summary: query.data,
    async acknowledge() {
      // An older poll must not restore the finished rows after acknowledgement.
      await queryClient.cancelQueries({ queryKey: options.queryKey });
      const next = await rpc.awaySummary.acknowledge();
      await queryClient.cancelQueries({ queryKey: options.queryKey });
      queryClient.setQueryData(options.queryKey, next);
      return next;
    },
  };
}
