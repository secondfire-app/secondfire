import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { koalaMemorySearchSetup } from "./koala-memory-search-deps.js";

/**
 * Koala fork, memoria: what the installation decides. The search needs its fingerprint
 * service. The agent that writes an answer is handed on where the API has one: whether it
 * answers is the space's own switch (koala_memory_answer_settings), off by default.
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

  it("hands on the agent that answers only when the API has one", () => {
    const env = { KOALA_FINGERPRINT_URL: "http://impronte:80" };
    expect(koalaMemorySearchSetup({ prisma, ask, env })?.search.ask).toBe(ask);
    expect(koalaMemorySearchSetup({ prisma, env })?.search).not.toHaveProperty("ask");
  });
});
