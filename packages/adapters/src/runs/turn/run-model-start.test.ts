import { expect, it, vi } from "vitest";
import { aiRecipient } from "../../models/ai-consent.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { runModelBackups, startRunModel } from "./run-model-start.js";

it("starts on the authorized organization key without hosted model access", async () => {
  const load = vi.fn(async () => "fixture-organization-key");
  const deps = {
    prisma: {
      organizationModelConnection: {
        findFirst: async () => ({ secretId: "fixture", ciphertext: "sealed" }),
      },
      spaceMember: {
        findUnique: async () => ({
          member: { role: "member", organization: { modelCredits: null, billing: null } },
        }),
      },
    },
    secretStore: { load },
    billingEnabled: true,
  } as unknown as ExecutorDeps;
  const run = { id: "run", userId: "user", spaceId: "space", modelPinned: false };
  const backups = runModelBackups(deps, run, {}, false, vi.fn(), true);
  const result = await startRunModel(
    deps,
    run,
    {
      provider: "openai",
      id: "fixture-model",
      credential: null,
      thinkingLevel: null,
      connectionId: "organization:shared",
    },
    undefined,
    backups,
    vi.fn(),
  );
  expect(result.start?.resolved).toMatchObject({
    apiKey: "fixture-organization-key",
    billing: "organization",
  });
  await expect(backups.load()).resolves.toEqual([]);
});

it("fails a removed organization selection before reading saved personal backups", async () => {
  const findPersonalChoices = vi
    .fn()
    .mockResolvedValue([{ provider: "openai", modelId: "fixture-backup", position: 1 }]);
  const deps = {
    prisma: {
      organizationModelConnection: { findFirst: async () => null },
      userModelRoleChoice: { findMany: findPersonalChoices },
      spaceSettingOverride: { findUnique: async () => null },
    },
    billingEnabled: false,
  } as unknown as ExecutorDeps;
  const run = { id: "run", userId: "user", spaceId: "space", modelPinned: false };
  const backups = runModelBackups(deps, run, {}, false, vi.fn(), true);
  const result = await startRunModel(
    deps,
    run,
    {
      provider: "openai",
      id: "fixture-model",
      credential: null,
      thinkingLevel: null,
      connectionId: "organization:removed",
    },
    undefined,
    backups,
    vi.fn(),
  );
  expect(result.failure?.message).toBe(
    "Il collegamento aziendale non è disponibile. Chiedi al titolare o a un amministratore.",
  );
  expect(findPersonalChoices).not.toHaveBeenCalled();
});

it("rifiuta il secondo modello della stessa chiave e un modello assegnato che esce dalla lista di Koala", async () => {
  const { resolveOrganizationModelKey } = await import("./run-model.js");
  const load = vi.fn(async () => "chiave-inventata");
  const deps = {
    prisma: {
      organizationModelConnection: {
        findFirst: vi.fn(
          async ({ where }: { where: { grantedModels: { some: { modelId: string } } } }) =>
            where.grantedModels.some.modelId === "A"
              ? { secretId: "inventato", ciphertext: "fittizio", supportsImages: false }
              : null,
        ),
      },
    },
    secretStore: { load },
    mcpAllowPrivateEndpoint: false,
  } as unknown as ExecutorDeps;
  const resolve = (id: string) =>
    resolveOrganizationModelKey(
      deps,
      { userId: "persona", spaceId: "ufficio" },
      "organization:chiave",
      "openai",
      id,
    );
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "");
  vi.stubEnv("KOALA_MODEL_IDS", "A,B");
  try {
    expect((await resolve("A")).billing).toBe("organization");
    load.mockClear();
    await expect(resolve("B")).rejects.toThrow("collegamento aziendale");
    expect(load).not.toHaveBeenCalled();
    vi.stubEnv("KOALA_MODEL_IDS", "B");
    await expect(resolve("A")).rejects.toThrow();
    expect(load).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each(["revoca", "sostituzione"] as const)(
  "ferma la lettura lenta di una chiave aziendale in caso di %s",
  async (change) => {
    const { resolveOrganizationModelKey } = await import("./run-model.js");
    let current: { secretId: string; ciphertext: string } | null = {
      secretId: "inventato",
      ciphertext: "prima-copia",
    };
    const deps = {
      prisma: { organizationModelConnection: { findFirst: async () => current } },
      secretStore: {
        load: async () => {
          current = change === "revoca" ? null : { secretId: "nuovo", ciphertext: "altra-copia" };
          return "chiave-inventata";
        },
      },
    } as unknown as ExecutorDeps;
    await expect(
      resolveOrganizationModelKey(
        deps,
        { spaceId: "ufficio", userId: "persona" },
        "organization:azienda",
        "openai",
        "fixture-model",
      ),
    ).rejects.toThrow("revocato");
  },
);
