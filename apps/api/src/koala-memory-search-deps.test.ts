import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { koalaMemoryAskAgentOn, koalaMemorySearchSetup } from "./koala-memory-search-deps.js";

/**
 * Koala fork, memoria: the two switches of the installation. The search needs its fingerprint
 * service; the agent that writes an answer stays off until the installation says so.
 */
describe("koala memory search setup", () => {
  const prisma = {} as PrismaClient;
  const ask = {
    runtime: {} as never,
    resolveModel: async () => {
      throw new Error("not called");
    },
  };

  it("is off without a fingerprint service", () => {
    expect(koalaMemorySearchSetup({ prisma, ask, env: {} })).toBeNull();
    expect(koalaMemorySearchSetup({ prisma, ask, env: { KOALA_FINGERPRINT_URL: " " } })).toBeNull();
  });

  it("has the search but not the answering agent unless the installation turns it on", () => {
    const env = { KOALA_FINGERPRINT_URL: "http://impronte:80" };
    expect(koalaMemorySearchSetup({ prisma, ask, env })?.search.ask).toBeUndefined();
    for (const value of ["", "true", "1", "off", "si"])
      expect(
        koalaMemorySearchSetup({ prisma, ask, env: { ...env, KOALA_MEMORY_ASK_AGENT: value } })
          ?.search.ask,
        value,
      ).toBeUndefined();
    expect(
      koalaMemorySearchSetup({ prisma, ask, env: { ...env, KOALA_MEMORY_ASK_AGENT: "on" } })?.search
        .ask,
    ).toBe(ask);
    expect(
      koalaMemorySearchSetup({ prisma, env: { ...env, KOALA_MEMORY_ASK_AGENT: "on" } })?.search,
    ).not.toHaveProperty("ask");
  });

  it("reads «on» whatever the case and the spaces", () => {
    expect(koalaMemoryAskAgentOn({ KOALA_MEMORY_ASK_AGENT: " On " })).toBe(true);
    expect(koalaMemoryAskAgentOn({})).toBe(false);
  });
});
