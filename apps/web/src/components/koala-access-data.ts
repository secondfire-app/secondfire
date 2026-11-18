import type { QueryClient } from "@tanstack/react-query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../lib/query/query";
import type { RpcClient } from "../lib/query/rpc";
import { useSpaceRpc } from "../lib/query/space-rpc";

export type KoalaAccessClient = RpcClient["koalaAccess"];

/** Access decisions come from the canonical service, with the existing user/space cache scope. */
export function useKoalaAccessCompany() {
  const queries = useSpaceQueries();
  return useQuery(queries.koalaAccess.company.queryOptions({ staleTime: 0 }));
}

export function useKoalaAccessAgent(botId: string) {
  const queries = useSpaceQueries();
  return useQuery(queries.koalaAccess.agent.queryOptions({ input: { botId }, staleTime: 0 }));
}

export function useKoalaAccessActions() {
  const api = useSpaceRpc().koalaAccess;
  const queries = useSpaceQueries();
  const client = useQueryClient();
  return {
    api,
    onChanged: async () => {
      await client.invalidateQueries({ queryKey: queries.koalaAccess.key() });
    },
  };
}

/** Permission changes use the existing roster channel, including its reconnect frame. */
export function refreshKoalaAccessOnFrame(
  client: QueryClient,
  userId: string | undefined,
  frame: { type: string },
) {
  if (frame.type !== "roster" || !userId) return Promise.resolve();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("koala-access:changed"));
  return client.invalidateQueries({
    predicate: (query) =>
      Array.isArray(query.queryKey[0]) &&
      query.queryKey[0][0] === `user:${userId}` &&
      query.queryKey[0].includes("koalaAccess"),
    refetchType: "active",
  });
}
