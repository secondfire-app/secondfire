import { deferred } from "@rakazo/core/test-async";
import { expect, it, vi } from "vitest";
import { followSideChatParent } from "./secondfire-side-chat-parent";

it("reads a side chat's level again after taking the parent's cursor and stays guarded while no stream follows", async () => {
  vi.useFakeTimers();
  const calls: string[] = [];
  const streams = [deferred(), deferred()];
  let emit: (event: { type: string }) => void = () => {};
  const head = vi.fn(async () => {
    calls.push("head");
    return { cursor: 7 + head.mock.calls.length };
  });
  const subscribe = vi.fn(async (cursor: number, onEvent: (event: { type: string }) => void) => {
    calls.push(`subscribe ${cursor}`);
    emit = onEvent;
    await streams[subscribe.mock.calls.length - 1]?.promise;
  });
  const changed = vi.fn(() => calls.push("changed"));
  const live = vi.fn((following: boolean) => calls.push(following ? "live" : "guarded"));
  const controller = new AbortController();
  void followSideChatParent({ head, subscribe }, changed, live, controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(calls).toEqual(["head", "changed", "live", "subscribe 8"]);
  emit({ type: "thread.progress" });
  emit({ type: "thread.message.created" });
  expect(changed).toHaveBeenCalledTimes(2);

  // A dropped stream guards the chat until the next cursor is taken and the level read again.
  calls.length = 0;
  streams[0]?.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(calls).toEqual(["guarded"]);
  await vi.advanceTimersByTimeAsync(500);
  expect(calls).toEqual(["guarded", "head", "changed", "live", "subscribe 9"]);
  controller.abort();
  vi.useRealTimers();
});
