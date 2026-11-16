import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { personCallIndexKey, refreshPersonCallsOnFrame } from "./koala-person-call-cache";

it("refreshes active space indexes on roster events and each successful stream reconnection", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const query = vi.fn(async () => [] as Array<{ revision: string }>);
  const observer = new QueryObserver(client, {
    queryKey: personCallIndexKey("person", "space"),
    queryFn: query,
  });
  const stop = observer.subscribe(() => {});
  try {
    await observer.refetch();
    const baseline = query.mock.calls.length;
    await refreshPersonCallsOnFrame(client, "person", { type: "alert" });
    expect(query).toHaveBeenCalledTimes(baseline);
    await refreshPersonCallsOnFrame(client, "person", { type: "roster" });
    expect(query).toHaveBeenCalledTimes(baseline + 1);
    query.mockResolvedValueOnce([{ revision: "after-reconnect" }]);
    // The server sends this initial roster frame on every successful stream opening.
    await refreshPersonCallsOnFrame(client, "person", { type: "roster" });
    expect(query).toHaveBeenCalledTimes(baseline + 2);
    await vi.waitFor(() =>
      expect(client.getQueryData(personCallIndexKey("person", "space"))).toEqual([
        { revision: "after-reconnect" },
      ]),
    );
  } finally {
    stop();
    client.clear();
  }
});
it("does no work for clients without an active person-call query", async () => {
  const client = new QueryClient();
  await refreshPersonCallsOnFrame(client, "person", { type: "roster" });
  expect(client.getQueryCache().getAll()).toEqual([]);
  client.clear();
});
