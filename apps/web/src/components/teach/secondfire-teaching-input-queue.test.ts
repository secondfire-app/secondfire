import type { TeachGesture, TeachInputBatch } from "@secondfire/contracts";
import { abortableDelay } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import { expect, it, vi } from "vitest";
import {
  enqueueTeachGesture,
  stopTeachGestures,
  TeachInputQueueFullError,
} from "./secondfire-teaching-input-queue";

it("dispatches the first gesture immediately and coalesces compatible events within 12 ms", async () => {
  vi.useFakeTimers();
  try {
    const gate = deferred();
    const send = vi.fn(async (batch: TeachInputBatch) => {
      if (batch.sequence === 1) await gate.promise;
    });
    const add = (gesture: TeachGesture) => enqueueTeachGesture("bot-order", "skill", gesture, send);
    const down = { kind: "pointer", button: "left", type: "down", x: 1, y: 1 } as const;
    const move = { ...down, type: "move", x: 2 } as const;
    const up = { ...down, type: "up", x: 3 } as const;
    const scroll = { kind: "scroll", direction: "right", amount: 2, x: 3, y: 2 } as const;
    const first = add(down);
    await Promise.resolve();
    expect(send.mock.calls.map(([batch]) => batch.gestures)).toEqual([[down]]);
    void add(move);
    void add({ ...move, x: 3 });
    void add(up);
    void add(scroll);
    const second = add({ ...scroll, amount: 3 });

    gate.resolve();
    await first;
    await vi.advanceTimersByTimeAsync(11);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await second;
    const modifier = { kind: "key", key: "ArrowLeft", modifiers: ["Shift"] } as const;
    await add({ ...modifier, modifiers: ["Shift"] });
    expect(send.mock.calls.map(([batch]) => batch.sequence)).toEqual([1, 2, 3]);
    expect(send.mock.calls[1]?.[0].gestures).toEqual([
      { ...move, x: 3 },
      up,
      { ...scroll, amount: 5 },
    ]);
    expect(send.mock.calls[2]?.[0].gestures).toEqual([modifier]);
  } finally {
    vi.useRealTimers();
  }
});

it("flushes the release before Stop and declines new gestures while stopping", async () => {
  const gate = deferred();
  const order: string[] = [];
  const send = async ({ sequence }: TeachInputBatch) => {
    if (sequence === 1) await gate.promise;
    order.push(String(sequence));
  };
  const add = (type: "down" | "up") =>
    enqueueTeachGesture(
      "bot-stop",
      "skill",
      {
        kind: "pointer",
        type,
        button: "left",
        x: 1,
        y: 1,
      },
      send,
    );
  void add("down");
  void add("up");
  const stopping = stopTeachGestures("bot-stop", "skill", async () => {
    order.push("stop");
  });
  await add("down");
  expect(order).toEqual([]);
  gate.resolve();
  await stopping;
  expect(order).toEqual(["1", "2", "stop"]);
});

it.each([30, 120])("bounds a 60 Hz drag for 3 seconds with %d ms per batch", async (serviceMs) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  try {
    const dispatched: TeachInputBatch[] = [];
    const outstanding = new Set<Promise<void>>();
    const send = async (batch: TeachInputBatch) => {
      dispatched.push(batch);
      await abortableDelay(serviceMs);
    };
    const add = (type: "down" | "move" | "up", x: number) => {
      const result = enqueueTeachGesture(
        `slow-${serviceMs}`,
        "skill",
        {
          kind: "pointer",
          type,
          button: "left",
          x,
          y: 1,
        },
        send,
      );
      outstanding.add(result);
      void result.then(() => outstanding.delete(result));
      return result;
    };
    void add("down", 0);
    let maximum = 0;
    for (let x = 1; x <= 180; x++) {
      await vi.advanceTimersByTimeAsync(1_000 / 60);
      void add("move", x);
      maximum = Math.max(maximum, outstanding.size);
    }
    const released = add("up", 181);
    await vi.advanceTimersByTimeAsync(2 * serviceMs + 12);
    await released;
    expect(maximum).toBeLessThanOrEqual(2);
    expect(dispatched.length).toBeLessThanOrEqual(Math.ceil(3_000 / serviceMs) + 2);
    const gestures = dispatched.flatMap((batch) => batch.gestures);
    const positions = gestures.flatMap((event) => (event.kind === "pointer" ? [event.x] : []));
    expect(positions).toEqual([...new Set(positions)].sort((a, b) => a - b));
    expect(gestures.at(0)).toMatchObject({ type: "down", x: 0 });
    expect(gestures.at(-2)).toMatchObject({ type: "move", x: 180 });
    expect(gestures.at(-1)).toMatchObject({ type: "up", x: 181 });
  } finally {
    vi.useRealTimers();
  }
});

it("starts a new stream after a failed batch and sends each gesture once", async () => {
  const dispatched: TeachInputBatch[] = [];
  const send = async (batch: TeachInputBatch) => {
    dispatched.push(batch);
    if (dispatched.length === 1) throw new Error("CONFLICT");
  };
  const add = (key: string) =>
    enqueueTeachGesture(
      "failed-batch",
      "skill",
      {
        kind: "key",
        key,
      },
      send,
    );
  const failed = add("a");
  const next = add("b");
  await expect(failed).rejects.toThrow("CONFLICT");
  await next;
  await add("c");
  expect(dispatched.map(({ sequence }) => sequence)).toEqual([1, 1, 2]);
  expect(dispatched[0]?.streamId).not.toBe(dispatched[1]?.streamId);
  expect(dispatched[1]?.streamId).toBe(dispatched[2]?.streamId);
  expect(dispatched.flatMap(({ gestures }) => gestures)).toEqual([
    { kind: "key", key: "a" },
    { kind: "key", key: "b" },
    { kind: "key", key: "c" },
  ]);
});

it("reports overload and keeps the release of an accepted press", async () => {
  const started = deferred();
  const gate = deferred();
  const dispatched: TeachInputBatch[] = [];
  const send = async (batch: TeachInputBatch) => {
    dispatched.push(batch);
    if (batch.sequence === 1) {
      started.resolve();
      await gate.promise;
    }
  };
  const add = (gesture: TeachGesture) => enqueueTeachGesture("overload", "skill", gesture, send);
  const down = { kind: "pointer", type: "down", button: "left", x: 1, y: 1 } as const;
  const press = add(down);
  await started.promise;
  const keys = Array.from({ length: 48 }, (_, index) => add({ kind: "key", key: String(index) }));
  await expect(add({ kind: "key", key: "overflow" })).rejects.toBeInstanceOf(
    TeachInputQueueFullError,
  );
  const release = add({ ...down, type: "up" });
  await expect(add({ ...down, type: "down" })).rejects.toBeInstanceOf(TeachInputQueueFullError);
  gate.resolve();
  await Promise.all([press, ...keys, release]);
  expect(dispatched).toHaveLength(6);
  expect(dispatched.flatMap(({ gestures }) => gestures)).toEqual([
    down,
    ...Array.from({ length: 48 }, (_, index) => ({ kind: "key", key: String(index) })),
    { ...down, type: "up" },
  ]);
});
