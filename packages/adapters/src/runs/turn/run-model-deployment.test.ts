import { MISSING_MODEL_RUN_ERROR } from "@rakazo/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { testCompanyModelRow } from "../../koala-access-executor.test-support.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { resolveConnectedModelKey, resolveModelKey } from "./run-model.js";

const scope = { userId: "member-example", spaceId: "space-example" };
const saved = {
  deploymentModelProvider: "anthropic",
  deploymentModelId: "claude-sonnet-5",
  deploymentModelCredentialCipher: "sealed-admin-key",
  modelCreditsEnabled: false,
};

function setup(billingEnabled: boolean, granted = false) {
  const load = vi.fn(async () => JSON.stringify({ kind: "api_key", key: "fake-admin-key" }));
  const deps = {
    billingEnabled,
    prisma: {
      spaceMember: { findUnique: async () => null },
      spaceSettingOverride: { findUnique: async () => null },
      userModelRoleChoice: { findMany: async () => [] },
      organizationModelConnection: granted
        ? testCompanyModelRow(scope, {
            provider: saved.deploymentModelProvider,
            modelId: saved.deploymentModelId,
          })
        : { findFirst: async () => null, findMany: async () => [] },
      deploymentSettings: { findUnique: vi.fn(async () => saved) },
      space: { findFirst: vi.fn(async () => null) },
      userModelPreference: { findFirst: vi.fn(async () => null) },
      userModelCredential: { findFirst: vi.fn(async () => null) },
    },
    secretStore: { load },
  } as unknown as ExecutorDeps;
  return { deps, load };
}

afterEach(() => vi.unstubAllEnvs());

describe("the model an admin set for everyone", () => {
  it("uses the granted company key and redacts it even with a legacy deployment choice", async () => {
    const { deps } = setup(false, true);
    vi.mocked(deps.prisma.deploymentSettings.findUnique).mockResolvedValue(null);
    const registerSecrets = vi.fn();
    const resolved = await resolveModelKey(
      deps,
      scope.userId,
      scope.spaceId,
      null,
      "anthropic",
      "claude-sonnet-5",
      registerSecrets,
      { adminSettings: saved },
    );
    expect(resolved.apiKey).toBe("fake-admin-key");
    expect(resolved.redact).toContain("fake-admin-key");
    expect(registerSecrets).toHaveBeenCalledWith(["fake-admin-key"]);
    expect(resolved.billing).toBe("organization");
  });

  it("restores the current shared model without a personal connection", async () => {
    const { deps, load } = setup(false, true);
    const result = await resolveConnectedModelKey(
      deps,
      scope,
      "anthropic",
      "claude-sonnet-5",
      undefined,
      true,
    );
    expect(result.credential).toBeNull();
    expect(result.resolved.apiKey).toBe("fake-admin-key");
    expect(load).toHaveBeenCalledOnce();
  });

  it("serves only the model it was saved for", async () => {
    const { deps, load } = setup(false, true);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-opus-5",
        undefined,
        { adminSettings: saved },
      ),
    ).rejects.toThrow("Manca un collegamento aziendale per questo modello");
    expect(load).not.toHaveBeenCalled();
  });

  it("never restores a legacy admin secret without a company grant", async () => {
    const { deps, load } = setup(false);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
      ),
    ).rejects.toThrow("Manca un collegamento aziendale per questo modello");
    expect(load).not.toHaveBeenCalled();
  });

  it("is never used for a call on model credits", async () => {
    const { deps, load } = setup(true);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
        { adminSettings: saved },
      ),
    ).rejects.toThrow("Manca un collegamento aziendale per questo modello");
    expect(load).not.toHaveBeenCalled();
  });

  it("is never used for a call the operator pays for", async () => {
    const { deps, load } = setup(false);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
        { operatorFunded: true, adminSettings: saved },
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });
});
