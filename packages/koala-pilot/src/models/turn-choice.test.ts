import type { PrismaClient } from "@rakazo/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pilotRunChoiceForTurn } from "./turn-choice.js";

const run = { userId: "user-1", spaceId: "space-1", botId: "bot-1" };
const defaults = {
  pinned: false,
  connected: false,
  preferred: false,
  deploymentProvider: undefined,
};

beforeEach(() => {
  vi.stubEnv("KOALA_PILOT", "1");
  vi.stubEnv("KOALA_GATEWAY_MODELS", undefined);
  vi.stubEnv("RAKAZO_LOCAL_MODELS", "cedro");
  vi.stubEnv("PI_DEFAULT_MODEL", undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("pilotRunChoiceForTurn", () => {
  it.each([
    ["a saved model", { pinned: true }, { modelProvider: "local" }],
    ["a connected credential", { connected: true }, { modelProvider: "local" }],
    ["a space model", { preferred: true }, {}],
    ["a deployment model", { deploymentProvider: "openrouter" }, {}],
    ["a personal provider", {}, { modelProvider: "openrouter" }],
  ])("keeps %s", async (_label, options, choice) => {
    const query = vi.fn();
    const prisma = { $queryRaw: query } as unknown as PrismaClient;
    expect(
      await pilotRunChoiceForTurn(prisma, run, choice, { ...defaults, ...options }),
    ).toBeUndefined();
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    ["a local deployment default", {}, { deploymentProvider: "local" }, null],
    [
      "an explicit local choice",
      { modelProvider: "local", modelId: "cedro", thinkingLevel: "high" },
      { preferred: true, deploymentProvider: "openrouter" },
      "high",
    ],
  ])("resolves %s through company grants", async (_label, choice, options, thinkingLevel) => {
    const query = vi.fn(async () => [{ id: "cedro" }]);
    const prisma = { $queryRaw: query } as unknown as PrismaClient;
    expect(
      await pilotRunChoiceForTurn(prisma, run, choice, { ...defaults, ...options }),
    ).toMatchObject({
      provider: "local",
      id: "cedro",
      thinkingLevel,
    });
    expect(query).toHaveBeenCalledOnce();
  });
});
