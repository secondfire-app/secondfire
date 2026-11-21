import { describe, expect, it } from "vitest";
import { BUILTIN_TOOL_NAMES } from "./bots/builtin-tools.js";
import { KOALA_JOHNNY_CALL_TOOL, KOALA_JOHNNY_TOOL_NAMES } from "./koala-johnny.js";
import {
  KOALA_JOHNNY_BUILTIN_TOOL_NAMES,
  koalaJohnnyDisabledTools,
  koalaJohnnyEnabledFromEnv,
  koalaJohnnyReviewerFromEnv,
} from "./koala-johnny-switch.js";

/**
 * Koala fork, unione 20/11/2026: the owner's copy on the Mac has no Johnny account and no bridge,
 * so Johnny is off unless the installation turns him on. Invented values only.
 */
describe("Johnny's switch", () => {
  it.each([undefined, "", "  ", "false", "0", "FALSE"])("reads %j as off", (value) => {
    expect(koalaJohnnyEnabledFromEnv(value)).toBe(false);
  });

  it.each(["true", "1", " TRUE "])("reads %j as on", (value) => {
    expect(koalaJohnnyEnabledFromEnv(value)).toBe(true);
  });

  it("names Johnny's reading account only by a plain user id", () => {
    expect(koalaJohnnyReviewerFromEnv(undefined)).toBeUndefined();
    expect(koalaJohnnyReviewerFromEnv("  ")).toBeUndefined();
    expect(koalaJohnnyReviewerFromEnv(" cmwq3t0aa000078lg7vm5abcd ")).toBe(
      "cmwq3t0aa000078lg7vm5abcd",
    );
    expect(() => koalaJohnnyReviewerFromEnv("johnny@example.com")).toThrow(
      /KOALA_JOHNNY_REVIEWER_USER_ID/,
    );
  });

  it("refuses a misspelled value instead of guessing", () => {
    expect(() => koalaJohnnyEnabledFromEnv("si")).toThrow(/KOALA_JOHNNY_ENABLED/);
    expect(() => koalaJohnnyEnabledFromEnv("yes please")).toThrow(/KOALA_JOHNNY_ENABLED/);
  });

  it("turns off call_johnny and every tool of Johnny's own while he is off", () => {
    expect(KOALA_JOHNNY_BUILTIN_TOOL_NAMES).toContain(KOALA_JOHNNY_CALL_TOOL);
    for (const name of KOALA_JOHNNY_TOOL_NAMES)
      expect(KOALA_JOHNNY_BUILTIN_TOOL_NAMES).toContain(name);
    // Only real built-ins, so the disabled set really holds them.
    for (const name of KOALA_JOHNNY_BUILTIN_TOOL_NAMES)
      expect(BUILTIN_TOOL_NAMES as readonly string[]).toContain(name);
    expect(koalaJohnnyDisabledTools(false)).toEqual(KOALA_JOHNNY_BUILTIN_TOOL_NAMES);
    expect(koalaJohnnyDisabledTools(true)).toEqual([]);
  });
});
