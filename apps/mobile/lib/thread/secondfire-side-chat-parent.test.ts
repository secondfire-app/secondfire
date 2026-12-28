import { deferred } from "@secondfire/core/test-async";
import { expect, it, vi } from "vitest";
import { followSideChatParent } from "./secondfire-side-chat-parent";

type Connection = { emit: (event: { type: string }) => void; open: () => void };

it("keeps a side chat guarded until the parent's stream opens, and drops calls from an ended stream", async () => {
  vi.useFakeTimers();
  const calls: string[] = [];
  const streams = [deferred(), deferred()];
  const connections: Connection[] = [];
  const head = vi.fn(async () => ({ cursor: 7 + head.mock.calls.length }));
  const subscribe = vi.fn(
    async (
      cursor: number,
      emit: Connection["emit"],
      open: Connection["open"],
      _signal: AbortSignal,
    ) => {
      calls.push(`subscribe ${cursor}`);
      connections.push({ emit, open });
      await streams[connections.length - 1]?.promise;
    },
  );
  const changed = vi.fn(() => calls.push("changed"));
  const live = vi.fn((following: boolean) => calls.push(following ? "live" : "guarded"));
  const controller = new AbortController();
  void followSideChatParent({ head, subscribe }, changed, live, controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  // Asked for, not yet open: nothing may count as followed.
  expect(calls).toEqual(["subscribe 8"]);
  connections[0]?.open();
  expect(calls).toEqual(["subscribe 8", "changed", "live"]);
  connections[0]?.emit({ type: "thread.progress" });
  connections[0]?.emit({ type: "thread.message.created" });
  expect(changed).toHaveBeenCalledTimes(2);

  calls.length = 0;
  streams[0]?.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(calls).toEqual(["guarded"]);
  await vi.advanceTimersByTimeAsync(500);
  expect(calls).toEqual(["guarded", "subscribe 9"]);
  connections[0]?.open();
  connections[0]?.emit({ type: "thread.message.created" });
  expect(calls).toEqual(["guarded", "subscribe 9"]);
  connections[1]?.open();
  expect(calls).toEqual(["guarded", "subscribe 9", "changed", "live"]);

  // A closed screen hears nothing more, not even the guard.
  calls.length = 0;
  controller.abort();
  streams[1]?.resolve();
  connections[1]?.emit({ type: "thread.message.created" });
  await vi.advanceTimersByTimeAsync(0);
  expect(calls).toEqual([]);
  vi.useRealTimers();
});
