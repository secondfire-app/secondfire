import { describe, expect, it } from "vitest";
import { CallOrder } from "./secondfire-call-order.js";

/** Takes places in order, without a database. */
function order(underWay = true) {
  let next = 0;
  return new CallOrder(
    {} as never,
    async () => next++,
    () => underWay,
  );
}

const speech = { type: "speech_started" } as const;

describe("places of a call's words", () => {
  it("takes a place as the sound starts, for each speaker on its own", async () => {
    const call = order();
    call.follow(speech);
    call.follow({ type: "audio", payload: "" });
    call.follow(speech);
    call.heard("bot", "Which one?");
    call.heard("user", "Never mind.");
    expect(await call.take("user", "Never mind.")).toBe(0);
    expect(await call.take("bot", "Which one?")).toBe(1);
  });

  it("puts lines handed over together where the first was said", async () => {
    const call = order();
    call.heard("user", "And the orders? ");
    call.heard("user", "The new ones.");
    expect(await call.take("user", "And the orders?  The new ones.")).toBe(0);
    expect(call.take("user", "The new ones.")).toBeUndefined();
  });

  it("forgets sound that brought no words", async () => {
    const call = order();
    call.follow(speech);
    call.quiet();
    call.heard("user", "Thanks.");
    expect(await call.take("user", "Thanks.")).toBe(1);
  });

  it("gives up the place of a line that is not heard", async () => {
    const call = order();
    call.follow({ type: "audio", payload: "" });
    call.follow({ type: "transcript", speaker: "agent", text: "No access." }, []);
    call.heard("user", "Are you there?");
    call.follow({ type: "audio", payload: "" });
    call.heard("bot", "Still checking.");
    expect(await call.take("user", "Are you there?")).toBe(1);
    expect(await call.take("bot", "Still checking.")).toBe(2);
  });

  it("takes no place while nothing can overtake the words", () => {
    const call = order(false);
    call.follow(speech);
    call.heard("user", "Hello.");
    expect(call.take("user", "Hello.")).toBeUndefined();
  });
});
