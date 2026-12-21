import { expect, it } from "vitest";
import { hangUpAndStop, takeVoiceStop } from "./secondfire-hang-up.js";

it("allows only the matching bot to consume a tap, exactly once", () => {
  hangUpAndStop("first", () => {
    expect(takeVoiceStop("second")).toBeUndefined();
    expect(takeVoiceStop("first")).toBe("stop");
    expect(takeVoiceStop("first")).toBeUndefined();
  });
});

it("never carries an unused Stop to the next call after a failed hang-up", () => {
  expect(() =>
    hangUpAndStop("first", () => {
      throw new Error("interrupted");
    }),
  ).toThrow("interrupted");
  expect(takeVoiceStop("first")).toBeUndefined();
});
