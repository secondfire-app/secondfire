import { describe, expect, it } from "vitest";
import { johnnyPhase, mentionsJohnny, parseJohnnySwitch } from "./protocol.js";

describe("Johnny protocol", () => {
  it("is opt-in and recognizes only Johnny's complete mention", () => {
    expect(parseJohnnySwitch(undefined)).toBe(false);
    expect(parseJohnnySwitch(" true ")).toBe(true);
    expect(() => parseJohnnySwitch("maybe")).toThrow();
    expect(mentionsJohnny("Ciao, @Johnny!")).toBe(true);
    expect(mentionsJohnny("a@johnny.example @Johnny2 @@Johnny")).toBe(false);
  });

  it("requires a delivery receipt before showing work", () => {
    const now = 120_000;
    const status = { createdAt: new Date(90_000), deliveredAt: null, connected: true };
    expect(johnnyPhase(status, now)).toBe("received");
    expect(johnnyPhase({ ...status, connected: false }, now)).toBe("offline");
    expect(johnnyPhase(status, 150_000)).toBe("offline");
    expect(johnnyPhase({ ...status, deliveredAt: new Date(now) }, now)).toBe("working");
  });
});
