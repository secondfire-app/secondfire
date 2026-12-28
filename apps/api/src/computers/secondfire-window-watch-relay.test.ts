import { userDeviceServerMessage } from "@secondfire/adapters";
import { describe, expect, it } from "vitest";
import { windowFrames, windowWatchRequest } from "./secondfire-window-watch-relay.js";

const actor = { userId: "user-1", spaceId: "space-1" };

async function* source(values: unknown[]) {
  yield* values;
}

describe("window watch relay", () => {
  it("sends requests the computer accepts, pinned to the caller's Space", () => {
    for (const call of [
      { method: "windowWatch" as const },
      { method: "windowWatchStop" as const },
      {
        method: "windowWatchPropose" as const,
        proposal: { kind: "click" as const, x: 0.25, y: 1 },
      },
    ]) {
      const request = windowWatchRequest(actor, call);
      expect(request).toMatchObject({ spaceId: "space-1", method: call.method });
      expect(userDeviceServerMessage.safeParse({ type: "request", id: "1", request }).success).toBe(
        true,
      );
    }
    const outside = { ...windowWatchRequest(actor, { method: "windowWatch" }), botId: "bot-1" };
    expect(
      userDeviceServerMessage.safeParse({ type: "request", id: "1", request: outside }).success,
    ).toBe(false);
  });

  it("relays only JPEG frames within the limit and stops at the first other value", async () => {
    const relayed: string[] = [];
    for await (const frame of windowFrames(
      source(["/9j/a", `/9j/${"x".repeat(700_000)}`, "/9j/b"]),
    ))
      relayed.push(frame);
    expect(relayed).toEqual(["/9j/a"]);
    for await (const frame of windowFrames(source([{ jpeg: "/9j/a" }]))) relayed.push(frame);
    expect(relayed).toEqual(["/9j/a"]);
  });
});
