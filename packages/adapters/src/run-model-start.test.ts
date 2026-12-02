import type { PrismaClient } from "@rakazo/db";
import { afterEach, expect, it, vi } from "vitest";
import { testCompanyModelRow } from "./koala-access-executor.test-support.js";
import { mainRole, withModelRoles } from "./models/model-roles.test-support.js";
import type { ExecutorDeps } from "./runs/executor/executor-deps.js";
import { resolveRunModel } from "./runs/turn/run-model.js";
import { runModelBackups, startRunModel } from "./runs/turn/run-model-start.js";
import { listPiCatalog } from "./runtime/pi/models/pi-models.js";

const run = { id: "run-test", userId: "user-test", spaceId: "space-test", modelPinned: false };
afterEach(() => vi.unstubAllEnvs());

it.each(["openrouter", "local"])(
  "refuses the deployment model %s without a company grant",
  async (provider) => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
    vi.stubEnv("PI_DEFAULT_PROVIDER", provider);
    vi.stubEnv("PI_DEFAULT_MODEL", "deployment-model");
    vi.stubEnv("RAKAZO_LOCAL_MODELS", "deployment-model");
    const prisma = withModelRoles({ secret: { findFirst: vi.fn() } }) as unknown as PrismaClient;
    const deps = {
      prisma,
      billingEnabled: false,
      deploymentModelConfigured: true,
      deploymentModelKey: provider === "local" ? undefined : "invented-deployment-key",
    } as ExecutorDeps;
    const backups = runModelBackups(deps, run, {}, false, vi.fn());
    const startOnBackup = vi.spyOn(backups, "startOnBackup");
    const result = await startRunModel(
      deps,
      run,
      { provider, id: "deployment-model", credential: null, thinkingLevel: null },
      undefined,
      backups,
      vi.fn(),
    );
    expect(result).toMatchObject({
      failure: { message: "Manca un collegamento aziendale per questo modello." },
    });
    expect(prisma.secret.findFirst).not.toHaveBeenCalled();
    expect(startOnBackup).toHaveBeenCalledOnce();
  },
);

it("starts the allowed backup when the primary and an earlier backup are disabled", async () => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "google:api-key");
  const main = listPiCatalog().find(
    (entry) => entry.provider === "anthropic" && !entry.placeholder,
  )!;
  const backup = listPiCatalog().find(
    (entry) => entry.provider === "google" && !entry.placeholder,
  )!;
  const credential = (provider: string) => ({
    id: `credential-${provider}`,
    userId: run.userId,
    provider,
    label: provider,
    defaultModel: null,
    thinkingLevel: null,
    secretId: `secret-${provider}`,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  });
  const prisma = withModelRoles(
    {
      organizationModelConnection: testCompanyModelRow(
        run,
        { provider: backup.provider, modelId: backup.id },
        { id: "secret-google", ciphertext: "invented-secret-google-key" },
        "google",
      ),
      userModelPreference: { findMany: vi.fn(async () => []) },
      userModelCredential: {
        findMany: vi.fn(async ({ where }: { where: { provider: string } }) => [
          credential(where.provider),
        ]),
      },
      secret: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          ciphertext: `invented-${where.id}-key`,
        })),
      },
    },
    [
      mainRole(run, main.provider, main.id),
      {
        ...mainRole(run, main.provider, main.id),
        organizationConnectionId: "refused",
        position: 1,
      },
      {
        ...mainRole(run, backup.provider, backup.id),
        organizationConnectionId: "google",
        position: 2,
      },
    ],
  ) as unknown as PrismaClient;
  const deps = {
    prisma,
    billingEnabled: false,
    secretStore: { load: vi.fn(async (text: string) => text), put: vi.fn() },
  } as unknown as ExecutorDeps;
  const backups = runModelBackups(deps, run, {}, false, vi.fn());
  const result = await startRunModel(
    deps,
    run,
    {
      provider: main.provider,
      id: main.id,
      credential: credential(main.provider),
      thinkingLevel: null,
    },
    undefined,
    backups,
    vi.fn(),
  );
  expect(result).toMatchObject({
    start: {
      provider: "google",
      id: backup.id,
      resolved: { apiKey: "invented-secret-google-key", ownCredential: true },
    },
  });
  expect(backups.unavailable.size).toBe(1);
  expect(deps.secretStore.put).not.toHaveBeenCalled();
});

it.each([
  ["openrouter", false],
  ["openrouter", true],
  ["xai", false],
  ["xai", true],
] as const)(
  "refuses deployment %s when a personal connection is disabled (bot override: %s)",
  async (provider, override) => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
    vi.stubEnv("PI_DEFAULT_PROVIDER", provider);
    vi.stubEnv("PI_DEFAULT_MODEL", "deployment-model");
    const saved = {
      id: "personal",
      userId: run.userId,
      provider,
      secretId: "personal-secret",
      label: "Personal",
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
    const prisma = withModelRoles(
      {
        bot: {
          findFirst: vi.fn(async () => ({
            modelProvider: provider,
            modelId: "personal-model",
            thinkingLevel: null,
          })),
        },
        deploymentSettings: { findUnique: vi.fn(async () => null) },
        userModelPreference: { findMany: vi.fn(async () => []) },
        userModelCredential: { findMany: vi.fn(async () => [saved]) },
        secret: {
          findFirst: vi.fn(async () => ({
            id: saved.secretId,
            ciphertext: "invented-personal-key",
          })),
        },
      },
      [mainRole(run, provider, "personal-model")],
    ) as unknown as PrismaClient;
    const deps = {
      prisma,
      billingEnabled: false,
      deploymentModelConfigured: true,
      deploymentModelKey: "invented-deployment-key",
      secretStore: { load: vi.fn(async (text: string) => text), put: vi.fn() },
    } as unknown as ExecutorDeps;
    await expect(
      resolveRunModel(deps, { ...run, ...(override ? { botId: "bot-test" } : {}) }),
    ).rejects.toThrow("Manca un collegamento aziendale per questo modello.");
    expect(deps.secretStore.load).not.toHaveBeenCalled();
    expect(deps.secretStore.put).not.toHaveBeenCalled();
  },
);
