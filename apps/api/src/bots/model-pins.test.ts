import type { Actor } from "@secondfire/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { assertRoutineModel } from "./model-pins.js";

const actor = { userId: "user-fixture", spaceId: "space-fixture" } as Actor;
const savedAllowlist = process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST;

afterEach(() => {
  if (savedAllowlist === undefined) delete process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST;
  else process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST = savedAllowlist;
  vi.unstubAllEnvs(); // SECONDFIRE: model-grants
});

describe("a routine's model pin", () => {
  it("refuses a provider the deployment allowlist leaves out, before reading credentials", async () => {
    process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST = "openrouter";
    const deps = {
      prisma: {
        userModelCredential: { findFirst: vi.fn() },
        secret: { findFirst: vi.fn() },
      },
      secrets: { load: vi.fn() },
    } as unknown as RouterDeps;
    await expect(
      assertRoutineModel(
        deps,
        actor,
        { modelProvider: "anthropic", modelId: "claude-haiku-5-5" },
        {} as never,
      ),
    ).rejects.toThrow("This model provider is not allowed on this server.");
    expect(deps.prisma.userModelCredential.findFirst).not.toHaveBeenCalled();
  });

  it("leaves a routine without its own pin alone", async () => {
    process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST = "openrouter";
    const deps = {
      prisma: {},
      secrets: {},
    } as unknown as RouterDeps;
    await expect(
      assertRoutineModel(deps, actor, { modelProvider: null, modelId: null }, {} as never),
    ).resolves.toBeUndefined();
  });

  it("accepts a granted company model without a personal connection", async () => {
    // SECONDFIRE: model-grants
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("RAKAZO_LOCAL_MODELS", "cedro");
    const deps = {
      prisma: {
        $queryRaw: vi.fn(async (query: TemplateStringsArray) =>
          query.join(" ").includes("secondfire_pilot_can_use")
            ? [{ allowed: true }]
            : [{ enabled: false }],
        ),
        userModelCredential: { findFirst: vi.fn() },
      },
      secrets: { load: vi.fn() },
    } as unknown as RouterDeps;
    await expect(
      assertRoutineModel(
        deps,
        actor,
        { modelProvider: "local", modelId: "cedro", botId: "bot-1" },
        {} as never,
      ),
    ).resolves.toBeUndefined();
    expect(deps.secrets.load).not.toHaveBeenCalled();
  });

  it("rejects a personal routine model when the company turned personal models off", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const deps = {
      prisma: {
        $queryRaw: vi.fn(async () => [{ enabled: false }]),
        userModelCredential: { findFirst: vi.fn(async () => ({ id: "cred-1" })) },
      },
      secrets: { load: vi.fn() },
    } as unknown as RouterDeps;
    await expect(
      assertRoutineModel(
        deps,
        actor,
        { modelProvider: "anthropic", modelId: "claude", botId: "bot-1" },
        {} as never,
      ),
    ).rejects.toThrow("L’azienda ha disattivato i modelli personali.");
  });
});
