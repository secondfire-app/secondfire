import type { PrismaClient } from "@secondfire/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pilotRunChoiceForTurn, validatePilotBotModel } from "./turn-choice.js";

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

const actor = { userId: "user-1", spaceId: "space-1" };

describe("validatePilotBotModel", () => {
  it("treats an azure alias as a personal credential when personal models are off", async () => {
    const findFirst = vi.fn(async () => ({ id: "cred-1" }));
    const prisma = {
      $queryRaw: vi.fn(async () => [{ enabled: false }]),
      userModelCredential: { findFirst },
    } as unknown as PrismaClient;
    await expect(
      validatePilotBotModel(prisma, actor, "bot-1", {
        provider: "azure",
        model: "gpt",
        credentialId: null,
      }),
    ).resolves.toEqual({ ok: false, error: "L’azienda ha disattivato i modelli personali." });
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        userId: actor.userId,
        provider: { in: ["azure", "azure-openai-responses"] },
      },
      select: { id: true },
    });
  });

  it("rejects a personal model with no credential id when the company turned personal models off", async () => {
    const prisma = {
      $queryRaw: vi.fn(async () => [{ enabled: false }]),
      userModelCredential: { findFirst: vi.fn(async () => ({ id: "cred-1" })) },
    } as unknown as PrismaClient;
    await expect(
      validatePilotBotModel(prisma, actor, "bot-1", {
        provider: "anthropic",
        model: "claude",
        credentialId: null,
      }),
    ).resolves.toEqual({ ok: false, error: "L’azienda ha disattivato i modelli personali." });
  });

  it("accepts a granted company model when personal models are off", async () => {
    const prisma = {
      $queryRaw: vi.fn(async (query: TemplateStringsArray) =>
        query.join(" ").includes("secondfire_pilot_can_use")
          ? [{ allowed: true }]
          : [{ enabled: false }],
      ),
      userModelCredential: { findFirst: vi.fn() },
    } as unknown as PrismaClient;
    await expect(
      validatePilotBotModel(prisma, actor, "bot-1", {
        provider: "local",
        model: "cedro",
        credentialId: null,
      }),
    ).resolves.toEqual({ ok: true, thinkingLevel: null });
    expect(prisma.userModelCredential.findFirst).not.toHaveBeenCalled();
  });

  it("leaves an unconnected hosted model to the upstream choice", async () => {
    const prisma = {
      $queryRaw: vi.fn(async () => [{ enabled: false }]),
      userModelCredential: { findFirst: vi.fn(async () => null) },
    } as unknown as PrismaClient;
    await expect(
      validatePilotBotModel(prisma, actor, "bot-1", {
        provider: "anthropic",
        model: "claude",
        credentialId: null,
      }),
    ).resolves.toBeUndefined();
  });

  it("leaves a personal provider alone when personal models stay on", async () => {
    const prisma = {
      $queryRaw: vi.fn(async () => [{ enabled: true }]),
      userModelCredential: { findFirst: vi.fn() },
    } as unknown as PrismaClient;
    await expect(
      validatePilotBotModel(prisma, actor, "bot-1", {
        provider: "anthropic",
        model: "claude",
        credentialId: null,
      }),
    ).resolves.toBeUndefined();
    expect(prisma.userModelCredential.findFirst).not.toHaveBeenCalled();
  });
});
