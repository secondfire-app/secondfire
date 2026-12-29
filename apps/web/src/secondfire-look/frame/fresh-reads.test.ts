import { deferred } from "@secondfire/core/test-async";
import { QueryObserver } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { queryClient } from "../../lib/query/query";
import { followFreshReads } from "./fresh-reads";

const KEY = ["roster"];
let answers: ReturnType<typeof deferred<string>>[];
let stop: () => void;

/** A page that shows the list, so it is read as soon as it is needed. */
function open() {
  answers = [];
  const observer = new QueryObserver(queryClient, {
    queryKey: KEY,
    retry: false,
    queryFn: () => {
      const answer = deferred<string>();
      answers.push(answer);
      return answer.promise;
    },
  });
  stop = observer.subscribe(() => {});
}
afterEach(() => {
  stop();
  queryClient.clear();
});

it("does not count the read already under way, nor what is written in the cache", async () => {
  open();
  const changed = vi.fn();
  const reads = followFreshReads([KEY], { changed, failed: vi.fn() });
  answers[0]!.resolve("before");
  await vi.waitFor(() => expect(queryClient.getQueryData(KEY)).toBe("before"));
  expect(reads.get(KEY)).toBeUndefined();

  reads.readAll();
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  queryClient.setQueryData(KEY, "written by the chats");
  expect(reads.get(KEY)).toBeUndefined();
  expect(changed).not.toHaveBeenCalled();

  answers[1]!.resolve("after");
  await vi.waitFor(() => expect(reads.get(KEY)).toBe("after"));
  reads.stop();
});

it("drops the read already under way when it asks for a new one", async () => {
  open();
  const reads = followFreshReads([KEY], { changed: vi.fn(), failed: vi.fn() });
  reads.readAll();
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  answers[1]!.resolve("after");
  await vi.waitFor(() => expect(reads.get(KEY)).toBe("after"));
  answers[0]!.resolve("before");
  await new Promise(setImmediate);
  expect(reads.get(KEY)).toBe("after");
  reads.stop();
});
