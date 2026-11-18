import { expect, it, vi } from "vitest";
import type { SpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { useAwaySummary } from "./use-away-summary";

const state = vi.hoisted(() => ({
  options: {} as Record<string, unknown>,
  acknowledge: vi.fn(async (_input: unknown) => ({ rows: [] })),
  cancel: vi.fn(),
  set: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: Record<string, unknown>) => {
    state.options = options;
    return { data: { asOf: "2026-11-15T10:00:00Z", rows: [] } };
  },
}));
vi.mock("../../lib/query/query", () => ({
  queryClient: { cancelQueries: state.cancel, setQueryData: state.set },
}));
const rpc = { awaySummary: { acknowledge: state.acknowledge } } as unknown as RpcClient;
const queries = {
  awaySummary: { get: { queryOptions: () => ({ queryKey: ["alice", "one", "away"] }) } },
} as unknown as SpaceQueries;
it.each([false, true])("polls only the open summary every minute: %s", (open) => {
  useAwaySummary(rpc, queries, true, open);
  expect(state.options.refetchInterval).toBe(open ? 60_000 : false);
  expect(state.options.refetchOnWindowFocus).toBe("always");
  expect(state.options.refetchOnMount).toBe("always");
});
it("acknowledges the current displayed snapshot", async () => {
  await useAwaySummary(rpc, queries, true, true).acknowledge();
  expect(state.acknowledge).toHaveBeenCalledWith({ asOf: "2026-11-15T10:00:00Z" });
});
