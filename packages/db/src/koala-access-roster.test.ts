import type { RealtimeFanout } from "@rakazo/adapter-kit";
import { flush } from "@rakazo/core/test-async";
import { expect, it, vi } from "vitest";
import { followKoalaAccessRosterChanges } from "./koala-access-roster.js";

function fanout() {
  const callbacks = new Map<string, Set<(payload: string) => void>>();
  return {
    callbacks,
    subscribe: async (topic: string, callback: (payload: string) => void) => {
      const set = callbacks.get(topic) ?? new Set();
      callbacks.set(topic, set);
      set.add(callback);
      return async () => {
        set.delete(callback);
        if (!set.size) callbacks.delete(topic);
      };
    },
    publish: async (topic: string, payload: string) => {
      for (const callback of callbacks.get(topic) ?? []) callback(payload);
    },
  };
}
it("delivers permission changes immediately while the original roster is throttled", async () => {
  vi.useFakeTimers();
  const realtime = fanout();
  const controller = new AbortController();
  const stream = followKoalaAccessRosterChanges(
    realtime as unknown as RealtimeFanout,
    "person",
    async () => ({ spaceIds: ["company"], threadIds: ["chat"] }),
    controller.signal,
  );
  try {
    await stream.next();
    const first = stream.next();
    await vi.advanceTimersByTimeAsync(0);
    await realtime.publish("thread:chat", "");
    await first;
    let delivered = false;
    const permission = stream.next().then((value) => {
      delivered = !value.done;
    });
    await vi.advanceTimersByTimeAsync(0);
    await realtime.publish("koala-access:company", "");
    await vi.advanceTimersByTimeAsync(0);
    expect(delivered).toBe(true);
    await permission;
  } finally {
    controller.abort();
    await stream.return(undefined);
    expect(realtime.callbacks.size).toBe(0);
    vi.useRealTimers();
  }
});
it("does not emit permission signals for companies outside the member's scope", async () => {
  const realtime = fanout();
  const controller = new AbortController();
  const stream = followKoalaAccessRosterChanges(
    realtime as unknown as RealtimeFanout,
    "person",
    async () => ({ spaceIds: ["company"], threadIds: [] }),
    controller.signal,
  );
  await stream.next();
  let delivered = false;
  const next = stream.next().then((value) => {
    delivered = !value.done;
  });
  await flush();
  await realtime.publish("koala-access:other", "");
  await flush();
  expect(delivered).toBe(false);
  controller.abort();
  await next;
  expect(realtime.callbacks.size).toBe(0);
});
