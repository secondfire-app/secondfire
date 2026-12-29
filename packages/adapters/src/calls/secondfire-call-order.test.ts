import { describe, expect, it } from "vitest";
import { CallOrder } from "./secondfire-call-order.js";

/** Takes places in order, without a database. */
function order() {
  let next = 0;
  return new CallOrder({} as never, async () => next++);
}

const speech = { type: "speech_started" } as const;
const sound = { type: "audio", payload: "" } as const;

describe("places of a call's words", () => {
  it("takes a place as the sound starts, for each speaker on its own", async () => {
    const call = order();
    call.follow(speech);
    call.follow(sound);
    // The first start gave no word before the next one, so the words are the second's.
    call.follow(speech);
    call.heard("bot", "Which one?");
    call.heard("user", "Never mind.");
    expect(await call.take("user", "Never mind.")).toBe(2);
    expect(await call.take("bot", "Which one?")).toBe(1);
  });

  it("puts lines handed over together where the first was said", async () => {
    const call = order();
    call.heard("user", "And the orders? ");
    call.heard("user", "The new ones.");
    expect(await call.take("user", "And the orders?  The new ones.")).toBe(0);
    expect(call.take("user", "The new ones.")).toBeUndefined();
  });

  it("forgets speech that brought no words", async () => {
    const call = order();
    call.follow(speech);
    call.quiet();
    call.heard("user", "Thanks.");
    expect(await call.take("user", "Thanks.")).toBe(1);
  });

  it("keeps the place of words that are recognized but not yet transcribed", async () => {
    const call = order();
    call.words();
    call.quiet();
    call.follow(speech);
    call.heard("user", "Thanks.");
    expect(await call.take("user", "Thanks.")).toBe(0);
  });

  it("gives no place to sound that is held back or thrown away", async () => {
    const call = order();
    call.follow(sound, []);
    call.heard("user", "Before?");
    call.follow(sound);
    call.heard("bot", "Which one?");
    expect(await call.take("user", "Before?")).toBe(0);
    expect(await call.take("bot", "Which one?")).toBe(1);
  });

  it("starts a new place for what is said after the caller cut the voice off", async () => {
    const call = order();
    call.follow(sound);
    call.follow(speech);
    call.heard("user", "Wait.");
    call.follow(sound);
    call.heard("bot", "Sure.");
    expect(await call.take("user", "Wait.")).toBe(1);
    expect(await call.take("bot", "Sure.")).toBe(2);
  });
});
