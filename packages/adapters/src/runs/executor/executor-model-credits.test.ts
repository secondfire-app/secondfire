import { describe, expect, it, vi } from "vitest";
import {
  createRunExecutor,
  testCompanyModelRow,
} from "../../koala-access-executor.test-support.js";
import { withModelRoles } from "../../models/model-roles.test-support.js";
import { listPiCatalog } from "../../runtime/pi/models/pi-models.js";

describe("funding selects credentials without deleting saved connections", () => {
  describe.each([false, true])("with stored-secret requirement=%s", (requireStoredSecret) => {
    it.each([
      { billingEnabled: true, mode: "credits", provider: "openrouter" },
      {
        billingEnabled: true,
        mode: "credits",
        balanceMicros: 1_000_000n,
        provider: "openrouter",
      },
      {
        billingEnabled: true,
        mode: "credits",
        provider: "openrouter",
        personal: false,
      },
      {
        billingEnabled: true,
        mode: "byok",
        provider: "openrouter",
        personal: false,
      },
      { billingEnabled: true, mode: "byok", provider: "openrouter" },
      // Existing balances and personal connections must never change the company payer.
      {
        billingEnabled: true,
        mode: "byok",
        balanceMicros: 1n,
        provider: "openrouter",
        personal: false,
      },
      {
        billingEnabled: true,
        mode: "byok",
        balanceMicros: 1n,
        provider: "openrouter",
      },
      { billingEnabled: false, mode: "credits", provider: "openrouter" },
      { billingEnabled: true, mode: "credits", provider: "openai" },
    ])(
      "$mode funding for $provider with billing=$billingEnabled",
      async ({ billingEnabled, mode, balanceMicros = 0n, provider, personal = true }) => {
        vi.stubEnv("PI_DEFAULT_PROVIDER", "openrouter");
        vi.stubEnv("OPENROUTER_API_KEY", "fixture-deployment-key");
        try {
          const model = listPiCatalog().find((entry) => entry.provider === provider)!;
          const scope = { userId: "user", spaceId: "space" };
          const load = vi.fn(async (_ciphertext: string, context: string) =>
            context === "fixture-company-secret" ? "fixture-company-key" : "fixture-personal-key",
          );
          for (const granted of [false, true]) {
            load.mockClear();
            const company = testCompanyModelRow(scope, { provider, modelId: model.id });
            const executor = createRunExecutor({
              billingEnabled,
              deploymentModelKey: "fixture-deployment-key",
              secretStore: { load, put: vi.fn() },
              prisma: withModelRoles({
                spaceMember: { findUnique: async () => null },
                organizationModelConnection: granted
                  ? company
                  : { findMany: async () => [], findFirst: async () => null },
                deploymentSettings: {
                  findUnique: async () => ({ modelCreditsEnabled: billingEnabled }),
                },
                userModelPreference: {
                  findFirst: async () =>
                    personal
                      ? {
                          credential: { id: "personal", provider, secretId: "personal-secret" },
                          modelId: model.id,
                        }
                      : null,
                },
                userModelCredential: {
                  findFirst: async () => (personal ? { id: "personal" } : null),
                },
                secret: {
                  findFirst: async () => ({
                    id: "personal-secret",
                    ciphertext: "fixture-ciphertext",
                  }),
                },
                space: {
                  findFirst: async () => ({
                    organization: { modelCredits: { mode, balanceMicros } },
                  }),
                  findUnique: async () => ({ organizationId: "org" }),
                },
                member: { findUnique: async () => ({ role: "owner" }) },
                billingAccount: { findUnique: async () => null },
                modelCreditAccount: { upsert: async () => ({ mode, balanceMicros }) },
              }),
            } as unknown as Parameters<typeof createRunExecutor>[0]);
            if (!granted) {
              await expect(
                executor.resolveConnectedModel(
                  { userId: "user", spaceId: "space" },
                  provider,
                  model.id,
                  undefined,
                  requireStoredSecret,
                ),
              ).rejects.toThrow("Manca un collegamento aziendale");
              expect(load).not.toHaveBeenCalled();
              continue;
            }
            const resolved = await executor.resolveConnectedModel(
              { userId: "user", spaceId: "space" },
              provider,
              model.id,
              undefined,
              requireStoredSecret,
            );
            expect(resolved.apiKey).toBe("fixture-company-key");
            expect(resolved.billing).toBe("organization");
            expect(resolved.connectionId).toBe("organization:fixture-company-model");
            expect(resolved.callObserver).toBeUndefined();
            expect(load).toHaveBeenCalledExactlyOnceWith(
              "fixture-company-ciphertext",
              "fixture-company-secret",
            );
          }
        } finally {
          vi.unstubAllEnvs();
        }
      },
    );
  });
});
