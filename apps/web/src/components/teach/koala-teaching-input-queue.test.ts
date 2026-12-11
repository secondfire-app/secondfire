import type { TeachGesture, TeachInputBatch } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { expect, it, vi } from "vitest";
import { enqueueTeachGesture, stopTeachGestures } from "./koala-teaching-input-queue";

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
