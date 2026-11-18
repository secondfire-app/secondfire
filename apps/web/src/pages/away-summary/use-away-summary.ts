import { useQuery } from "@tanstack/react-query";
import type { SpaceQueries } from "../../lib/query/query";
import { queryClient } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";

/** Personal, space-scoped cache; refresh while open and when the person returns. */
export function useAwaySummary(
  rpc: RpcClient,
  queries: SpaceQueries,
  enabled: boolean,
  open: boolean,
) {
  const options = queries.awaySummary.get.queryOptions();
  const query = useQuery({
    ...options,
    enabled,
    refetchInterval: open ? 60_000 : false,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
  });
  return {
    summary: query.data,
    async acknowledge() {
      if (!query.data) throw new Error("No summary snapshot to acknowledge");
      const asOf = query.data.asOf;
      // An older poll must not restore the finished rows after acknowledgement.
      await queryClient.cancelQueries({ queryKey: options.queryKey });
      const next = await rpc.awaySummary.acknowledge({ asOf });
      await queryClient.cancelQueries({ queryKey: options.queryKey });
      queryClient.setQueryData(options.queryKey, next);
      return next;
    },
  };
}
