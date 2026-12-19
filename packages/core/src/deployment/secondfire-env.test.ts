import { describe, expect, it } from "vitest";
import { isSecondfirePilot, readSecondfireEnv, readSecondfireEnvExact } from "./secondfire-env.js";

describe("readSecondfireEnv", () => {
  it("reads the legacy KOALA_* variable when only the old name is set", () => {
    expect(readSecondfireEnv("PILOT", { KOALA_PILOT: "1" })).toBe("1");
    expect(isSecondfirePilot({ KOALA_PILOT: "1" })).toBe(true);
  });

  it("reads the new SECONDFIRE_* variable when only the new name is set", () => {
    expect(readSecondfireEnv("PILOT", { SECONDFIRE_PILOT: "1" })).toBe("1");
    expect(isSecondfirePilot({ SECONDFIRE_PILOT: "1" })).toBe(true);
  });

  it("prefers SECONDFIRE_* over KOALA_* when both are set", () => {
    expect(
      readSecondfireEnv("PILOT", {
        SECONDFIRE_PILOT: "0",
        KOALA_PILOT: "1",
      }),
    ).toBe("0");
    expect(isSecondfirePilot({ SECONDFIRE_PILOT: "0", KOALA_PILOT: "1" })).toBe(false);
    expect(
      readSecondfireEnv("NEWS_FILE", {
        SECONDFIRE_NEWS_FILE: "/new.json",
        KOALA_NEWS_FILE: "/old.json",
      }),
    ).toBe("/new.json");
  });

  it("falls back to KOALA_* when SECONDFIRE_* is empty string", () => {
    expect(
      readSecondfireEnv("PILOT", {
        SECONDFIRE_PILOT: "",
        KOALA_PILOT: "1",
      }),
    ).toBe("1");
  });

  it("returns undefined when neither variable is set", () => {
    expect(readSecondfireEnv("PILOT", {})).toBeUndefined();
    expect(isSecondfirePilot({})).toBe(false);
  });
});

describe("readSecondfireEnvExact", () => {
  it("preserves an explicit empty SECONDFIRE_* value instead of falling back", () => {
    expect(
      readSecondfireEnvExact("DISABLED_WORKSPACE_APPS", {
        SECONDFIRE_DISABLED_WORKSPACE_APPS: "",
        KOALA_DISABLED_WORKSPACE_APPS: "mail,calendar,collections",
      }),
    ).toBe("");
  });

  it("falls back to KOALA_* when SECONDFIRE_* is undefined", () => {
    expect(
      readSecondfireEnvExact("DISABLED_WORKSPACE_APPS", {
        KOALA_DISABLED_WORKSPACE_APPS: "mail",
      }),
    ).toBe("mail");
    expect(
      readSecondfireEnvExact("DISABLED_WORKSPACE_APPS", {
        KOALA_DISABLED_WORKSPACE_APPS: "",
      }),
    ).toBe("");
    expect(readSecondfireEnvExact("DISABLED_WORKSPACE_APPS", {})).toBeUndefined();
  });
});
