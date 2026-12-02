import type * as Db from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExecutorDeps } from "../runs/executor/executor-deps.js";
import { resolveConnectedModelKey, resolveModelKey } from "../runs/turn/run-model.js";

vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof Db>()),
  organizationForMember: async () => ({ organizationId: "organization-example" }),
  creditAccount: async () => ({ mode: "credits", balanceMicros: 1000000n }),
}));
const scope = { userId: "member-example", spaceId: "space-example" };
const offering = {
  id: "offering-example",
  connectionId: "operator-connection",
  provider: "anthropic",
  modelId: "approved-model",
  price: { input: 1, output: 2, cacheRead: 0, cacheWrite: 1 },
};
function setup() {
  vi.stubEnv(
    "MODEL_CREDIT_OFFERINGS",
    JSON.stringify({ defaultOfferingId: offering.id, offerings: [offering] }),
  );
  const personal = {
    id: "personal-connection",
    secretId: "personal-secret",
    provider: offering.provider,
  };
  const findUnique = vi.fn(async () => ({
    id: offering.connectionId,
    provider: offering.provider,
    userId: "operator-example",
    secretId: "operator-secret",
  }));
  const findFirst = vi.fn(async ({ where }: { where: { id: string } }) => ({
    id: where.id,
    ciphertext: where.id,
  }));
  const load = vi.fn(async (sealed: string) =>
    JSON.stringify({
      kind: "api_key",
      key: sealed === "operator-secret" ? "fake-operator-key" : "fake-personal-key",
    }),
  );
  const organizationConnection =
    vi.fn<() => Promise<{ secretId: string; ciphertext: string } | null>>();
  const deps = {
    billingEnabled: true,
    prisma: {
      userModelCredential: { findUnique, findFirst: vi.fn(async () => personal) },
      userModelPreference: { findFirst: vi.fn(async () => null) },
      space: {
        findFirst: vi.fn(async () => ({
          organization: { modelCredits: { mode: "credits", balanceMicros: 1000000n } },
        })),
      },
      spaceMember: { findUnique: async () => null },
      userModelRoleChoice: { findMany: async () => [] },
      spaceModelRoleChoice: { findMany: async () => [] },
      spaceSettingOverride: { findUnique: async () => null },
      secret: { findFirst },
      organizationModelConnection: { findFirst: organizationConnection, findMany: async () => [] },
    },
    secretStore: { load },
  } as unknown as ExecutorDeps;
  return { deps, personal, load, findUnique, findFirst, organizationConnection };
}
afterEach(() => vi.unstubAllEnvs());
describe("explicit model credit funding", () => {
  it("refuses the deployment offering even when a personal connection exists", async () => {
    const { deps, load, findUnique } = setup();
    await expect(
      resolveConnectedModelKey(
        deps,
        scope,
        offering.provider,
        offering.modelId,
        undefined,
        true,
        `credits:${offering.id}`,
      ),
    ).rejects.toThrow("Seleziona un modello collegato dall’azienda");
    expect(load).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });
  it("keeps included operator checks outside the purchased-credit allowlist", async () => {
    const { deps, load, findUnique } = setup();
    vi.stubEnv("OPENROUTER_API_KEY", "fake-included-checker-key");
    const registerSecrets = vi.fn();
    const result = await resolveModelKey(
      deps,
      scope.userId,
      scope.spaceId,
      null,
      "openrouter",
      "typesafe/jev-1.14",
      registerSecrets,
      { operatorFunded: true },
    );
    expect(result.apiKey).toBe("fake-included-checker-key");
    expect(registerSecrets).toHaveBeenCalledWith(["fake-included-checker-key"]);
    expect(result.callObserver).toBeUndefined();
    expect(result.connectionId).toBeUndefined();
    expect(result.billing).toBe("deployment");
    expect(load).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });
  it("rejects a caller mixing operator expense and credit-funded selection", async () => {
    const { deps, load } = setup();
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        offering.provider,
        offering.modelId,
        undefined,
        { operatorFunded: true, creditOfferingId: offering.id },
      ),
    ).rejects.toThrow("Conflicting model funding");
    expect(load).not.toHaveBeenCalled();
  });
  it.each(["personal", "credits", "operator"])(
    "rejects a company connection mixed with %s funding",
    async (source) => {
      const { deps, personal, load, organizationConnection } = setup();
      await expect(
        resolveModelKey(
          deps,
          scope.userId,
          scope.spaceId,
          source === "personal" ? personal : null,
          offering.provider,
          offering.modelId,
          undefined,
          {
            connectionId: "organization:company",
            creditOfferingId: source === "credits" ? offering.id : undefined,
            operatorFunded: source === "operator",
          },
        ),
      ).rejects.toThrow("Conflicting model funding");
      expect(load).not.toHaveBeenCalled();
      expect(organizationConnection).not.toHaveBeenCalled();
    },
  );
  it("refuses a personal call before loading or charging either payer", async () => {
    const { deps, personal, load, findUnique } = setup();
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        personal,
        offering.provider,
        offering.modelId,
      ),
    ).rejects.toThrow("Seleziona un modello collegato dall’azienda");
    expect(load).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });
  it.each([
    { model: "unapproved-model", id: offering.id },
    { model: offering.modelId, id: "withdrawn-offering" },
  ])("refuses changed model or offering before loading a credential", async ({ model, id }) => {
    const { deps, load } = setup();
    await expect(
      resolveConnectedModelKey(
        deps,
        scope,
        offering.provider,
        model,
        undefined,
        true,
        `credits:${id}`,
      ),
    ).rejects.toThrow("Seleziona un modello collegato dall’azienda");
    expect(load).not.toHaveBeenCalled();
  });
  it("fails a missing personal secret without switching to credits", async () => {
    const { deps, personal, findFirst, findUnique } = setup();
    findFirst.mockResolvedValue(null as never);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        personal,
        offering.provider,
        offering.modelId,
      ),
    ).rejects.toThrow("Seleziona un modello collegato dall’azienda");
    expect(findUnique).not.toHaveBeenCalled();
  });
  it("never turns a missing pinned personal connection into deployment funding", async () => {
    const { deps, load } = setup();
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        offering.provider,
        offering.modelId,
        undefined,
        { requireStoredSecret: true },
      ),
    ).rejects.toThrow("Seleziona un modello collegato dall’azienda");
    expect(load).not.toHaveBeenCalled();
  });
  it("rejects contradictory personal and credit funding", async () => {
    const { deps, personal, load } = setup();
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        personal,
        offering.provider,
        offering.modelId,
        undefined,
        { creditOfferingId: offering.id },
      ),
    ).rejects.toThrow("Seleziona un modello collegato dall’azienda");
    expect(load).not.toHaveBeenCalled();
  });
  it("refuses a saved credit choice once the allowlist leaves its provider out", async () => {
    const { deps, load } = setup();
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openrouter");
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        offering.provider,
        offering.modelId,
        undefined,
        { creditOfferingId: offering.id },
      ),
    ).rejects.toThrow("Seleziona un modello collegato dall’azienda");
    expect(load).not.toHaveBeenCalled();
  });
});

it("leaves an unpinned backup unavailable when only a credit offering exists", async () => {
  const { deps, load, findUnique } = setup();
  vi.mocked(deps.prisma.userModelCredential.findFirst).mockResolvedValue(null);
  await expect(
    resolveConnectedModelKey(deps, scope, offering.provider, offering.modelId, undefined, true),
  ).rejects.toThrow("Manca un collegamento aziendale");
  expect(load).not.toHaveBeenCalled();
  expect(findUnique).not.toHaveBeenCalled();
});

describe("organization model funding", () => {
  it("runs a selected organization connection without a credit observer", async () => {
    const { deps, load, findUnique, organizationConnection } = setup();
    const connectionId = "organization:team-connection";
    organizationConnection.mockResolvedValue({ secretId: "org-secret", ciphertext: "sealed-org" });
    load.mockResolvedValueOnce(JSON.stringify({ kind: "api_key", key: "fake-team-key" }));
    const result = await resolveModelKey(
      deps,
      scope.userId,
      scope.spaceId,
      null,
      offering.provider,
      offering.modelId,
      undefined,
      { connectionId },
    );
    expect(result).toMatchObject({
      apiKey: "fake-team-key",
      billing: "organization",
      connectionId,
    });
    expect(result.callObserver).toBeUndefined();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("refuses a stale organization selection before loading a key or routing to credits", async () => {
    const { deps, load, findUnique, organizationConnection } = setup();
    organizationConnection.mockResolvedValue(null);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        offering.provider,
        offering.modelId,
        undefined,
        { connectionId: "organization:removed" },
      ),
    ).rejects.toThrow("Il collegamento aziendale non è disponibile");
    expect(load).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });
});
