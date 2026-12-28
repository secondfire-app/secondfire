import { deferred } from "@secondfire/core/test-async";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

vi.mock("./query", () => ({ queryClient: new QueryClient() }));

import { spaceChanged } from "./space-changes";

it("reads Pilot's state again after a run change without aborting the read in flight", async () => {
  const client = new QueryClient();
  const first = deferred<string>();
  const signals: AbortSignal[] = [];
  const observer = new QueryObserver(client, {
    queryKey: [["user:user-1", "space:space-1", "pilot", "chat"], { type: "query" }],
    queryFn: ({ signal }) => (signals.push(signal) === 1 ? first.promise : "after the change"),
  });
  const unsubscribe = observer.subscribe(() => {});
  const changed = spaceChanged("runs", client);
  first.resolve("before the change");
  await changed;
  expect(signals.map(({ aborted }) => aborted)).toEqual([false, false]);
  expect(observer.getCurrentResult().data).toBe("after the change");
  unsubscribe();
  client.clear();
});
