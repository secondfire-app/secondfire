import { SecretStoreUnavailableError } from "@rakazo/adapter-kit";
import * as adapters from "@rakazo/adapters";
import { listPiCatalog, serializeModelSecret } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { getLogger } from "@rakazo/logging";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  availableModel,
  owner,
  setupModelSettings as setup,
} from "./model-settings.test-support.js";

const companyConnection = "organization:company-model-one";
const anotherModel = listPiCatalog().find(
  (entry) =>
    entry.provider === availableModel.provider &&
    !entry.placeholder &&
    entry.id !== availableModel.id,
)!;

describe("model catalog offered to pickers", () => {
  it("leaves out a model remembered by a bot until the company grants that exact model", async () => {
    const { call, prisma } = setup();
    const saved = "openai/gpt-5.5-pro:batch";
    vi.mocked(prisma.bot.findMany).mockResolvedValue([
      { modelProvider: "openrouter", modelId: saved },
    ] as never);

    const { response } = await call("models/list", null);

    expect(response?.status).toBe(200);
    const { json } = (await response!.json()) as {
      json: Array<{ provider: string; id: string }>;
    };
    const openrouter = json.filter((entry) => entry.provider === "openrouter");
    expect(openrouter.map((entry) => entry.id)).toEqual([availableModel.id]);
    expect(openrouter.some((entry) => entry.id === saved)).toBe(false);
  });
});

describe("model backup settings API", () => {
  it("reads and saves the granted company model when default-model billing is unavailable", async () => {
    const { call, deps, roles } = setup();
    const primary = { provider: availableModel.provider, modelId: availableModel.id };
    deps.env.deploymentModelConfigured = true;
    deps.billing = {
      status: vi.fn().mockRejectedValue(new Error("Fixture billing read failed")),
    } as unknown as NonNullable<typeof deps.billing>;

    const save = await call("models/setRole", { role: "main", primary });
    expect(save.response.status).toBe(200);
    expect((await save.response.json()).json).toMatchObject({ primary, deploymentPrimary: null });
    expect(roles()).toEqual([expect.objectContaining({ ...primary, position: 0 })]);
    const read = await call("models/role", { role: "main" });
    expect(read.response.status).toBe(200);
    expect((await read.response.json()).json).toMatchObject({ primary, deploymentPrimary: null });
  });

  it("replaces a Space's organization model only when a main model is chosen", async () => {
    const { call, prisma } = setup();
    const primary = { provider: availableModel.provider, modelId: availableModel.id };
    await call("models/setRole", { role: "main", backups: [] });
    await call("models/setRole", { role: "approval", primary });
    expect(prisma.spaceMember.updateMany).not.toHaveBeenCalled();

    expect((await call("models/setRole", { role: "main", primary })).response.status).toBe(200);
    expect(prisma.spaceMember.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationModelConnectionId: null }),
      }),
    );
  });

  it("keeps the organization model when the saved list is not the one the Space runs", async () => {
    const { call, prisma } = setup({
      overrides: [{ userId: owner.userId, spaceId: owner.spaceId }],
    });
    const primary = { provider: availableModel.provider, modelId: availableModel.id };
    const save = await call("models/setRole", { role: "main", primary, scope: "account" });
    expect(save.response.status).toBe(200);
    expect(prisma.spaceMember.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a compatible catalog placeholder outside the enabled list", async () => {
    const { call, userModelRoleChoice } = setup({
      compatible: { enabledModelIds: ["enabled"], defaultModel: "enabled" },
    });
    const { response } = await call("models/setBackups", [
      { provider: "openai-compatible", modelId: "custom" },
    ]);
    expect(response.status).toBe(400);
    expect(userModelRoleChoice.createMany).not.toHaveBeenCalled();
  });

  it("reads the member's account list, ignoring stale Space copies and other users", async () => {
    const { call, prisma } = setup({
      existing: [
        { userId: "user-one", provider: "openrouter", modelId: availableModel.id, position: 0 },
        {
          userId: "user-one",
          spaceId: "space-one",
          provider: "openrouter",
          modelId: "stale-space-copy",
          position: 0,
        },
        { userId: "user-two", provider: "openrouter", modelId: "other-user", position: 0 },
      ],
    });

    const { response } = await call("models/backups", null);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      json: [{ provider: "openrouter", modelId: availableModel.id }],
    });
    expect(prisma.userModelRoleChoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: owner.userId, role: "main" } }),
    );
  });

  it("reads and writes a Space's own list while it overrides the account's", async () => {
    const { call, rows } = setup({
      grantedModelIds: [availableModel.id, anotherModel.id],
      overrides: [{ userId: owner.userId, spaceId: owner.spaceId }],
      existing: [
        { userId: owner.userId, provider: "openrouter", modelId: availableModel.id, position: 0 },
        {
          userId: owner.userId,
          spaceId: owner.spaceId,
          provider: "openrouter",
          modelId: anotherModel.id,
          position: 0,
        },
      ],
    });

    const legacy = await call("models/backups", null);
    expect((await legacy.response.json()).json).toEqual([
      { provider: "openrouter", modelId: anotherModel.id },
    ]);
    const account = await call("models/role", { role: "main", scope: "account" });
    expect((await account.response.json()).json.backups).toEqual([
      expect.objectContaining({ modelId: availableModel.id }),
    ]);

    const input = [{ provider: availableModel.provider, modelId: availableModel.id }];
    expect((await call("models/setBackups", input)).response.status).toBe(200);
    expect(rows()).toEqual([
      expect.objectContaining({ modelId: availableModel.id }),
      expect.objectContaining({ spaceId: owner.spaceId, modelId: availableModel.id }),
    ]);

    // An explicit account write leaves the Space's copy alone.
    const accountWrite = await call("models/setRole", {
      role: "main",
      scope: "account",
      backups: [],
    });
    expect(accountWrite.response.status).toBe(200);
    expect(rows()).toEqual([
      expect.objectContaining({ spaceId: owner.spaceId, modelId: availableModel.id }),
    ]);
  });

  it("persists an ordered list for a connected usable model without changing the primary", async () => {
    const { call, prisma, rows, roles } = setup();
    const input = [{ provider: availableModel.provider, modelId: availableModel.id }];

    const { response } = await call("models/setBackups", input);

    expect(response.status).toBe(200);
    // An installed app's backup list writes the main role.
    expect(roles()).toEqual([
      expect.objectContaining({ role: "main", position: 1, modelId: availableModel.id }),
    ]);
    expect(rows()).toEqual([
      {
        userId: owner.userId,
        provider: availableModel.provider,
        modelId: availableModel.id,
        position: 0,
      },
    ]);
    const preferences = (
      prisma as unknown as {
        userModelPreference: {
          upsert: ReturnType<typeof vi.fn>;
          updateMany: ReturnType<typeof vi.fn>;
        };
      }
    ).userModelPreference;
    expect(preferences.upsert).not.toHaveBeenCalled();
    expect(preferences.updateMany).not.toHaveBeenCalled();
  });

  it("rejects disconnected models, duplicate targets, and lists over the configured bound", async () => {
    const disconnected = setup();
    const invalid = await disconnected.call("models/setBackups", [
      { provider: "not-connected", modelId: "unknown-model" },
    ]);
    expect(invalid.response.status).toBeGreaterThanOrEqual(400);
    expect(disconnected.userModelRoleChoice.deleteMany).not.toHaveBeenCalled();

    const duplicate = setup();
    const repeated = { provider: availableModel.provider, modelId: availableModel.id };
    const duplicateResponse = await duplicate.call("models/setBackups", [repeated, repeated]);
    expect(duplicateResponse.response.status).toBeGreaterThanOrEqual(400);
    expect(duplicate.userModelRoleChoice.deleteMany).not.toHaveBeenCalled();

    const oversized = setup();
    const tooMany = Array.from({ length: 11 }, (_, index) => ({
      provider: availableModel.provider,
      modelId: `${availableModel.id}-${index}`,
    }));
    const oversizedResponse = await oversized.call("models/setBackups", tooMany);
    expect(oversizedResponse.response.status).toBeGreaterThanOrEqual(400);
    expect(oversized.userModelRoleChoice.deleteMany).not.toHaveBeenCalled();
  });

  it("rejects a known catalog model when its provider is disconnected without replacing saved backups", async () => {
    const disconnectedModel = listPiCatalog().find(
      (entry) => entry.provider === "anthropic" && !entry.placeholder,
    )!;
    const existing = {
      userId: owner.userId,
      provider: availableModel.provider,
      modelId: availableModel.id,
      position: 0,
    };
    const { call, userModelRoleChoice, rows } = setup({ existing: [existing] });

    const { response } = await call("models/setBackups", [
      { provider: disconnectedModel.provider, modelId: disconnectedModel.id },
    ]);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      json: { message: "Scegli un collegamento aziendale disponibile per questo modello." },
    });
    expect(userModelRoleChoice.deleteMany).not.toHaveBeenCalled();
    expect(userModelRoleChoice.createMany).not.toHaveBeenCalled();
    expect(rows()).toEqual([existing]);
  });

  it("accepts a backup on a second enabled openai-compatible model", async () => {
    const { call, rows } = setup({
      compatible: { enabledModelIds: ["local-a", "local-b"], defaultModel: "local-a" },
    });

    const { response } = await call("models/setBackups", [
      { provider: "openai-compatible", modelId: "local-b" },
    ]);

    expect(response.status).toBe(200);
    expect(rows()).toEqual([
      expect.objectContaining({ provider: "openai-compatible", modelId: "local-b", position: 0 }),
    ]);
  });

  it("rejects a backup on an openai-compatible model outside the enabled list", async () => {
    const { call, userModelRoleChoice } = setup({
      compatible: { enabledModelIds: ["local-a"], defaultModel: "local-a" },
    });

    const { response } = await call("models/setBackups", [
      { provider: "openai-compatible", modelId: "local-z" },
    ]);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      json: { message: "Scegli un collegamento aziendale disponibile per questo modello." },
    });
    expect(userModelRoleChoice.deleteMany).not.toHaveBeenCalled();
  });

  it("isolates writes between users", async () => {
    const actor: Actor = {
      ...owner,
      userId: "user-two",
      spaceId: "space-two",
      email: "two@rakazo.test",
    };
    const kept = { userId: owner.userId, provider: "openrouter", modelId: "keep", position: 0 };
    const { rows, call, userModelRoleChoice } = setup({ actor, existing: [kept] });

    await call("models/setBackups", []);

    expect(rows()).toEqual([kept]);
    expect(userModelRoleChoice.deleteMany).toHaveBeenCalledWith({
      where: { userId: actor.userId, role: "main" },
    });
  });
});

describe("Space model overrides", () => {
  it("starts a Space's own models from the account's and drops them when it follows again", async () => {
    const { call, rows } = setup({
      existing: [
        { userId: owner.userId, provider: "openrouter", modelId: availableModel.id, position: 0 },
      ],
    });
    const overrides = async () =>
      (await (await call("spaceSettings/overrides", null)).response.json()).json;
    expect(await overrides()).toEqual([]);

    const customize = await call("spaceSettings/setOverride", { setting: "models", enabled: true });
    expect((await customize.response.json()).json).toEqual(["models"]);
    expect(rows()).toEqual([
      expect.objectContaining({ modelId: availableModel.id }),
      expect.objectContaining({ spaceId: owner.spaceId, modelId: availableModel.id }),
    ]);

    // Changes now land in the Space's copy only.
    expect((await call("models/setBackups", [])).response.status).toBe(200);
    expect(rows()).toEqual([expect.objectContaining({ modelId: availableModel.id })]);

    const reset = await call("spaceSettings/setOverride", { setting: "models", enabled: false });
    expect((await reset.response.json()).json).toEqual([]);
    expect(await overrides()).toEqual([]);
    const legacy = await call("models/backups", null);
    expect((await legacy.response.json()).json).toEqual([
      { provider: "openrouter", modelId: availableModel.id },
    ]);
  });
});

const visionModel = listPiCatalog().find(
  (entry) => entry.provider === "openrouter" && !entry.placeholder && entry.images,
)!;
const textOnlyModel = listPiCatalog().find(
  (entry) => entry.provider === "openrouter" && !entry.placeholder && entry.images === false,
)!;

describe("role-based model settings API", () => {
  describe("approval deployment default availability", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    });

    function clearApprovalEnvironment() {
      for (const key of [
        "RAKAZO_AUTO_REVIEW_PROVIDER",
        "RAKAZO_AUTO_REVIEW_MODEL",
        "RAKAZO_LOCAL_MODELS",
        "PI_DEFAULT_PROVIDER",
        "PI_DEFAULT_MODEL",
        "PI_DEFAULT_CREDENTIALS",
        "OPENROUTER_API_KEY",
      ])
        vi.stubEnv(key, undefined);
    }

    it.each(["account", "space"])(
      "omits an unconnected approval default in %s reads and saves",
      async (scope) => {
        clearApprovalEnvironment();
        const { call, prisma } = setup();
        vi.mocked(prisma.userModelCredential.findMany).mockResolvedValue([]);
        for (const procedure of ["models/role", "models/setRole"]) {
          const { response } = await call(procedure, { role: "approval", scope });
          expect(response.status).toBe(200);
          expect((await response.json()).json).toMatchObject({
            primary: null,
            deploymentPrimary: null,
          });
        }
        expect(prisma.organizationModelConnection.findMany).toHaveBeenCalled();
        expect(prisma.userModelCredential.findMany).not.toHaveBeenCalled();
      },
    );

    it.each(["deployment", "connection", "local"])(
      "shows an approval default only when %s configuration includes a company grant",
      async (configuration) => {
        clearApprovalEnvironment();
        vi.stubEnv("RAKAZO_AUTO_REVIEW_PROVIDER", availableModel.provider);
        vi.stubEnv("RAKAZO_AUTO_REVIEW_MODEL", availableModel.id);
        const { call, prisma } = setup({
          grantedModelIds: configuration === "connection" ? [availableModel.id] : [],
        });
        const credentials = await prisma.userModelCredential.findMany({
          where: { userId: owner.userId },
        });
        vi.mocked(prisma.userModelCredential.findMany).mockResolvedValue([]);
        if (configuration === "deployment") vi.stubEnv("OPENROUTER_API_KEY", "fake-key");
        if (configuration === "connection") {
          vi.mocked(prisma.userModelCredential.findMany).mockResolvedValue(credentials);
        }
        if (configuration === "local") vi.stubEnv("RAKAZO_LOCAL_MODELS", "local-judge");
        const { response } = await call("models/role", { role: "approval" });
        expect(response.status).toBe(200);
        expect((await response.json()).json.deploymentPrimary).toEqual(
          configuration === "connection"
            ? {
                provider: availableModel.provider,
                modelId: availableModel.id,
                credentialId: companyConnection,
              }
            : null,
        );
      },
    );

    it.each([true, false])(
      "omits an operator-funded approval model with credits on: %s",
      async (credits) => {
        clearApprovalEnvironment();
        vi.stubEnv("OPENROUTER_API_KEY", "fake-key");
        const { call } = setup({ credits, grantedModelIds: [] });
        for (const procedure of ["models/role", "models/setRole"]) {
          const { response } = await call(procedure, { role: "approval" });
          expect(response.status).toBe(200);
          const view = (await response.json()).json;
          expect(view.deploymentPrimary).toBeNull();
          expect(view.deploymentIncluded).toBeUndefined();
        }
        const main = await call("models/role", { role: "main" });
        expect((await main.response.json()).json.deploymentIncluded).toBeUndefined();
      },
    );

    it("leaves the operator-funded verifier out of company settings", async () => {
      clearApprovalEnvironment();
      vi.stubEnv("RAKAZO_AUTO_REVIEW_PROVIDER", "jev");
      vi.stubEnv("TYPESAFE_API_KEY", "fake-key");
      const { call } = setup({ credits: true });
      const { response } = await call("models/role", { role: "approval" });
      expect((await response.json()).json).toMatchObject({
        deploymentPrimary: null,
      });
    });

    it("preserves a saved approval model when its connection is unavailable", async () => {
      clearApprovalEnvironment();
      const { call, prisma } = setup();
      const primary = { provider: availableModel.provider, modelId: availableModel.id };
      const saved = await call("models/setRole", { role: "approval", primary });
      expect(saved.response.status).toBe(200);
      vi.mocked(prisma.userModelCredential.findMany).mockResolvedValue([]);
      const { response } = await call("models/role", { role: "approval" });
      expect(response.status).toBe(200);
      expect((await response.json()).json).toMatchObject({ primary, deploymentPrimary: null });
    });

    it("keeps an approval default served by a connection stored under a provider alias", async () => {
      clearApprovalEnvironment();
      vi.stubEnv("RAKAZO_AUTO_REVIEW_PROVIDER", "azure");
      vi.stubEnv("RAKAZO_AUTO_REVIEW_MODEL", "gpt-4o");
      const { call } = setup({
        credentialProvider: "azure-openai-responses",
        grantedModelIds: ["gpt-4o"],
      });
      const { response } = await call("models/role", { role: "approval" });
      expect(response.status).toBe(200);
      expect((await response.json()).json.deploymentPrimary).toEqual({
        provider: "azure",
        credentialId: companyConnection,
        modelId: "gpt-4o",
      });
    });

    it.each(["retired", "missing", "unreadable"])(
      "omits an approval default with %s authentication",
      async (state) => {
        clearApprovalEnvironment();
        const { call, prisma, deps } = setup();
        if (state === "retired") {
          vi.mocked(deps.secrets.load).mockResolvedValue(
            serializeModelSecret({ kind: "oauth", reconnectRequired: true }),
          );
        } else if (state === "missing") {
          vi.mocked(prisma.organizationModelConnection.findMany).mockResolvedValue([]);
        } else {
          vi.mocked(deps.secrets.load).mockRejectedValue(new Error("Unreadable fixture"));
        }
        const { response } = await call("models/role", { role: "approval" });
        expect(response.status).toBe(200);
        expect((await response.json()).json.deploymentPrimary).toBeNull();
      },
    );

    it.each([true, false])(
      "checks whether a compatible connection enables the approval model: %s",
      async (enabled) => {
        clearApprovalEnvironment();
        vi.stubEnv("RAKAZO_AUTO_REVIEW_PROVIDER", "openai-compatible");
        vi.stubEnv("RAKAZO_AUTO_REVIEW_MODEL", "judge");
        const { call } = setup({
          compatible: { enabledModelIds: enabled ? ["judge"] : ["other"], defaultModel: "other" },
        });
        const { response } = await call("models/role", { role: "approval" });
        expect(response.status).toBe(200);
        expect((await response.json()).json.deploymentPrimary).toEqual(
          enabled
            ? { provider: "openai-compatible", modelId: "judge", credentialId: companyConnection }
            : null,
        );
      },
    );

    it.each([true, false])(
      "checks the current private endpoint policy for an approval default: %s",
      async (allowPrivateEndpoint) => {
        clearApprovalEnvironment();
        vi.stubEnv("RAKAZO_AUTO_REVIEW_PROVIDER", "openai-compatible");
        vi.stubEnv("RAKAZO_AUTO_REVIEW_MODEL", "judge");
        const { call } = setup({
          allowPrivateEndpoint,
          compatible: { enabledModelIds: ["judge"], defaultModel: "judge" },
        });
        const { response } = await call("models/role", { role: "approval" });
        expect(response.status).toBe(200);
        expect((await response.json()).json.deploymentPrimary).toEqual(
          allowPrivateEndpoint
            ? { provider: "openai-compatible", modelId: "judge", credentialId: companyConnection }
            : null,
        );
      },
    );

    it.each([true, false])(
      "checks the current public endpoint policy for an approval default: %s",
      async (allowPublic) => {
        clearApprovalEnvironment();
        vi.stubEnv("RAKAZO_AUTO_REVIEW_PROVIDER", "openai-compatible");
        vi.stubEnv("RAKAZO_AUTO_REVIEW_MODEL", "judge");
        vi.stubEnv("RAKAZO_OPENAI_COMPAT_ALLOW_PUBLIC", allowPublic ? "1" : "0");
        const { call } = setup({
          compatible: {
            enabledModelIds: ["judge"],
            defaultModel: "judge",
            baseUrl: "https://models.example.test/v1",
          },
        });
        const { response } = await call("models/role", { role: "approval" });
        expect(response.status).toBe(200);
        expect((await response.json()).json.deploymentPrimary).toEqual(
          allowPublic
            ? { provider: "openai-compatible", modelId: "judge", credentialId: companyConnection }
            : null,
        );
      },
    );

    it.each([
      { name: "no authentication", apiKey: undefined, headers: undefined },
      { name: "an API key", apiKey: "fake-model-key", headers: undefined },
      { name: "custom headers", apiKey: undefined, headers: { "X-Auth": "fake-model-header" } },
    ])("checks public transport security with $name", async ({ apiKey, headers }) => {
      clearApprovalEnvironment();
      vi.stubEnv("RAKAZO_AUTO_REVIEW_PROVIDER", "openai-compatible");
      vi.stubEnv("RAKAZO_AUTO_REVIEW_MODEL", "judge");
      vi.stubEnv("RAKAZO_OPENAI_COMPAT_ALLOW_PUBLIC", "1");
      for (const secure of [true, false]) {
        const { call, deps } = setup({
          compatible: { enabledModelIds: ["judge"], defaultModel: "judge" },
        });
        vi.mocked(deps.secrets.load).mockResolvedValue(
          serializeModelSecret({
            kind: "openai_compatible",
            baseUrl: `${secure ? "https" : "http"}://models.example.test/v1`,
            enabledModelIds: ["judge"],
            apiKey,
            headers,
          }),
        );
        const { response } = await call("models/role", { role: "approval" });
        expect(response.status).toBe(200);
        expect((await response.json()).json.deploymentPrimary).toEqual(
          secure || (!apiKey && !headers)
            ? { provider: "openai-compatible", modelId: "judge", credentialId: companyConnection }
            : null,
        );
      }
    });

    it.each([true, false])(
      "checks subscription access to an approval model against the live catalog: %s",
      async (listed) => {
        clearApprovalEnvironment();
        vi.stubEnv("RAKAZO_AUTO_REVIEW_PROVIDER", "openai-codex");
        vi.stubEnv("RAKAZO_AUTO_REVIEW_MODEL", "gpt-5.3-codex-spark");
        const { call, deps } = setup({
          credentialProvider: "openai-codex",
          grantedModelIds: ["gpt-5.3-codex-spark"],
          codexCatalog: {
            read: vi.fn(async () =>
              listed
                ? ["gpt-5.3-codex-spark", "gpt-6-luna"].map((slug) => ({
                    slug,
                    reasoningEfforts: [],
                    supportsFastTier: false,
                  }))
                : [],
            ),
          },
        });
        vi.mocked(deps.secrets.load).mockResolvedValue(
          serializeModelSecret({
            kind: "oauth",
            credential: {
              type: "oauth",
              access: "fake-access",
              refresh: "fake-refresh",
              expires: Date.now() + 60_000,
              accountId: "fixture-account",
            },
          }),
        );
        const { response } = await call("models/role", { role: "approval" });
        expect(response.status).toBe(200);
        expect((await response.json()).json.deploymentPrimary).toEqual(
          listed
            ? {
                provider: "openai-codex",
                modelId: "gpt-5.3-codex-spark",
                credentialId: companyConnection,
              }
            : null,
        );
      },
    );

    it("keeps reads and committed saves successful during a secret-store outage", async () => {
      clearApprovalEnvironment();
      const warn = vi.spyOn(getLogger(), "warn");
      const { call, deps, roles } = setup();
      const primary = { provider: availableModel.provider, modelId: availableModel.id };
      expect((await call("models/setRole", { role: "approval", primary })).response.status).toBe(
        200,
      );
      vi.mocked(deps.secrets.load).mockRejectedValue(new SecretStoreUnavailableError());
      const denied = await call("models/setRole", { role: "approval", primary });
      expect(denied.response.status).toBe(503);
      expect(roles().some((row) => row.role === "approval")).toBe(true);
      for (const procedure of ["models/role", "models/setRole"]) {
        const { response } = await call(procedure, {
          role: "approval",
          ...(procedure === "models/setRole" ? { primary: null, backups: [] } : {}),
        });
        expect(response.status).toBe(200);
        expect((await response.json()).json.deploymentPrimary).toBeNull();
      }
      expect(roles().filter((row) => row.role === "approval")).toEqual([]);
      expect(warn).toHaveBeenCalledWith("Chat model preference unavailable", {
        errorName: expect.any(String),
      });
    });
  });

  it("saves a computer-use model only when it can see images", async () => {
    const { call } = setup({ grantedModelIds: [visionModel.id, textOnlyModel.id] });
    const accepted = await call("models/setRole", {
      role: "computer",
      primary: { provider: "openrouter", modelId: visionModel.id },
    });
    expect(accepted.response.status).toBe(200);
    const refused = await call("models/setRole", {
      role: "computer",
      primary: { provider: "openrouter", modelId: textOnlyModel.id },
    });
    expect(refused.response.status).toBe(400);
  });
  it("says whether the main model reads images, as computer use decides it", async () => {
    const { call } = setup({ grantedModelIds: [visionModel.id, textOnlyModel.id] });
    const seesImages = async (modelId: string) => {
      const saved = await call("models/setRole", {
        role: "main",
        primary: { provider: "openrouter", modelId },
      });
      expect(saved.response.status).toBe(200);
      const read = await call("models/role", { role: "main" });
      return (await read.response.json()).json.seesImages;
    };
    expect(await seesImages(visionModel.id)).toBe(true);
    expect(await seesImages(textOnlyModel.id)).toBe(false);
    const approval = await call("models/role", { role: "approval" });
    expect((await approval.response.json()).json.seesImages).toBeUndefined();
  });
  it("restricts computer use to the named image model when a single company key serves two models", async () => {
    const { call, deps } = setup({
      compatible: { defaultModel: "text", enabledModelIds: ["text", "vision"] },
    });
    vi.mocked(deps.secrets.load).mockResolvedValue(
      serializeModelSecret({
        kind: "openai_compatible",
        baseUrl: "http://127.0.0.1:11434/v1",
        enabledModelIds: ["text", "vision"],
        models: { text: { images: false }, vision: { images: true } },
      }),
    );
    const choices = await call("models/forRole", { role: "computer" });
    expect((await choices.response.json()).json.map((entry: { id: string }) => entry.id)).toEqual([
      "vision",
    ]);
    for (const [modelId, status] of [
      ["text", 400],
      ["vision", 200],
    ] as const) {
      expect(
        (
          await call("models/setRole", {
            role: "computer",
            primary: { provider: "openai-compatible", modelId },
          })
        ).response.status,
      ).toBe(status);
    }
  });
  it("offers only image-capable models for computer use", async () => {
    const { call } = setup({ grantedModelIds: [visionModel.id, textOnlyModel.id] });
    const { response } = await call("models/forRole", { role: "computer" });
    const entries: Array<{ id: string; images?: boolean }> = (await response.json()).json;
    expect(entries.some((entry) => entry.id === visionModel.id)).toBe(true);
    expect(entries.some((entry) => entry.images === false)).toBe(false);
  });
  it("accepts a decision model pinned to the provider's only connection", async () => {
    const { call } = setup({ grantedModelIds: [availableModel.id, "typesafe/jev-1.14"] });
    const primary = {
      provider: "openrouter",
      modelId: "typesafe/jev-1.14",
      credentialId: "organization:company-model-one",
    };
    const { response } = await call("models/setRole", { role: "approval", primary });
    expect(response.status).toBe(200);
    expect((await response.json()).json.primary).toMatchObject(primary);
  });
  it("stores approval choices independently of main backups using the existing connection", async () => {
    const { call, rows, prisma } = setup({
      grantedModelIds: [availableModel.id, "typesafe/jev-1.14"],
    });
    const primary = { provider: "openrouter", modelId: "typesafe/jev-1.14" };
    const { response } = await call("models/setRole", {
      role: "approval",
      primary,
      backups: [{ provider: availableModel.provider, modelId: availableModel.id }],
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.json.primary).toEqual({
      ...primary,
      credentialId: "organization:company-model-one",
    });
    expect(prisma.userModelRoleChoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: owner.userId, role: "approval" } }),
    );
    const read = await call("models/role", { role: "approval" });
    expect((await read.response.json()).json).toEqual(body.json);
    expect(rows()).toEqual([]);
  });
  it("filters decision models out of main choices and rejects saving them for main", async () => {
    const { call } = setup({ grantedModelIds: [availableModel.id, "typesafe/jev-1.14"] });
    const main = await call("models/forRole", { role: "main" });
    expect(
      (await main.response.json()).json.some(
        (entry: { protocol?: string }) => entry.protocol === "decisions",
      ),
    ).toBe(false);
    const approval = await call("models/forRole", { role: "approval" });
    expect((await approval.response.json()).json).toContainEqual(
      expect.objectContaining({ id: "typesafe/jev-1.14", protocol: "decisions" }),
    );
    const invalid = await call("models/setRole", {
      role: "main",
      primary: { provider: "openrouter", modelId: "typesafe/jev-1.14" },
    });
    expect(invalid.response.status).toBe(400);
  });
  it("rejects stale sessions and unavailable connections without replacing settings", async () => {
    const { call } = setup();
    const stale = await call("models/setRole", {
      role: "approval",
      expectedUserId: "different-user",
      primary: null,
    });
    expect(stale.response.status).toBe(403);
    const missing = await call("models/setRole", {
      role: "approval",
      primary: { provider: "not-connected", modelId: "model" },
    });
    expect(missing.response.status).toBe(400);
    const read = await call("models/role", { role: "approval" });
    expect((await read.response.json()).json).toMatchObject({ primary: null, backups: [] });
  });
  it("lists the same model on two company connections, each validated on its own", async () => {
    const model = { provider: availableModel.provider, modelId: availableModel.id };
    const ids = ["company-a", "company-b"];
    const { call, roles, prisma } = setup({
      companyConnections: ids.map((id) => ({
        ...model,
        id,
        granted: [model.modelId],
        ciphertext: "invented-" + id,
      })),
    });
    const primary = { ...model, credentialId: "organization:company-a" };
    const backup = { ...model, credentialId: "organization:company-b" };
    const view = await call("models/forRole", { role: "main" });
    expect((await view.response.json()).json).toContainEqual(
      expect.objectContaining({
        id: model.modelId,
        credentialIds: [primary.credentialId, backup.credentialId],
      }),
    );
    const saved = await call("models/setRole", { role: "main", primary, backups: [backup] });
    expect(saved.response.status).toBe(200);
    expect((await saved.response.json()).json).toMatchObject({ primary, backups: [backup] });
    expect(roles().map((row) => [row.position, row.organizationConnectionId])).toEqual([
      [0, ids[0]],
      [1, ids[1]],
    ]);
    for (const unavailable of [model, { ...model, credentialId: "organization:removed" }]) {
      expect(
        (await call("models/setRole", { role: "main", primary: unavailable })).response.status,
      ).toBe(400);
    }
    expect(prisma.userModelCredential.findMany).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "offers and accepts only granted company connections with credits configured (%s)",
    async (credits) => {
      const { call, prisma, deps } = setup();
      if (credits) {
        deps.billing = { modelCreditsEnabled: true } as never;
        vi.stubEnv(
          "MODEL_CREDIT_OFFERINGS",
          JSON.stringify({
            defaultOfferingId: "approved",
            offerings: [
              {
                id: "approved",
                connectionId: "operator",
                provider: availableModel.provider,
                modelId: availableModel.id,
                price: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
              },
            ],
          }),
        );
        Object.assign(prisma.userModelCredential, {
          findUnique: vi.fn(async () => ({
            id: "operator",
            userId: "operator-owner",
            provider: availableModel.provider,
            secretId: "operator-secret",
          })),
        });
      }
      const connection = (id: string) => ({
        id,
        userId: owner.userId,
        provider: "openrouter",
        label: id,
        secretId: `${id}-secret`,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        userPreferences: [],
      });
      Object.assign(prisma.userModelCredential, {
        findMany: vi.fn(async () => [
          connection("credential-personal"),
          connection("credential-work"),
        ]),
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) => connection(where.id)),
      });
      const serves = vi
        .spyOn(adapters, "connectionServesModel")
        .mockImplementation(
          async (_deps, _userId, credential, _provider, modelId) =>
            modelId !== availableModel.id || credential.secretId === "credential-personal-secret",
        );
      try {
        for (const [procedure, input] of [
          ["models/forRole", { role: "main" }],
          ["models/list", null],
        ] as const) {
          const catalog = (await (await call(procedure, input)).response.json()).json as Array<{
            id: string;
            credentialIds?: string[];
          }>;
          expect(catalog.find((entry) => entry.id === availableModel.id)?.credentialIds).toEqual([
            companyConnection,
          ]);
        }
        const model = { provider: availableModel.provider, modelId: availableModel.id };
        const wrong = await call("models/setRole", {
          role: "main",
          primary: { ...model, credentialId: "credential-work" },
        });
        expect(wrong.response.status).toBe(400);
        const right = await call("models/setRole", {
          role: "main",
          primary: { ...model, credentialId: companyConnection },
        });
        expect(right.response.status).toBe(200);
        if (credits) {
          const funded = await call("models/setRole", {
            role: "main",
            primary: { ...model, creditOfferingId: "approved" },
          });
          expect(funded.response.status).toBe(400);
          expect(await funded.response.json()).toMatchObject({
            json: { code: "MODEL_CREDIT_OFFERING_UNAVAILABLE" },
          });
        }
      } finally {
        vi.unstubAllEnvs();
        serves.mockRestore();
      }
    },
  );
  it("reads both company keys once and offers only explicitly granted live models", async () => {
    const bundled = listPiCatalog()
      .filter((entry) => entry.provider === "openrouter" && !entry.placeholder)
      .map((entry) => entry.id);
    const granted = bundled.slice(0, 20).map((id) => id + "-preview");
    const ungranted = "never-granted-preview";
    const { call, prisma, secrets } = setup({
      companyConnections: ["a", "b"].map((id) => ({
        id,
        provider: "openrouter",
        modelId: bundled[0]!,
        granted: [bundled[0]!, ...granted],
        ciphertext: "invented-" + id,
      })),
    });
    const lists = vi
      .spyOn(adapters.ProviderCatalogCache.prototype, "read")
      .mockImplementation(async ({ secretId }) =>
        secretId === "a-secret" ? bundled : [...bundled, ...granted, ungranted],
      );
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "");
    try {
      const { response } = await call("models/forRole", { role: "main" });
      expect(response.status).toBe(200);
      const catalog = (await response.json()).json as Array<{
        id: string;
        credentialIds?: string[];
      }>;
      expect(catalog.filter((entry) => granted.includes(entry.id))).toHaveLength(20);
      expect(catalog.find((entry) => entry.id === granted[0])?.credentialIds).toEqual([
        "organization:b",
      ]);
      expect(catalog.some((entry) => entry.id === ungranted)).toBe(false);
      expect(catalog.find((entry) => entry.id === bundled[0])?.credentialIds).toEqual([
        "organization:a",
        "organization:b",
      ]);
      expect(secrets.load).toHaveBeenCalledTimes(2);
      expect(prisma.bot.findMany).not.toHaveBeenCalled();
    } finally {
      lists.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it.each(["models/list", "models/forRole"])(
    "decrypts each Grok connection once per catalog request for %s",
    async (procedure) => {
      const { call, secrets } = setup({ grok: true });
      expect(
        (await call(procedure, procedure === "models/list" ? {} : { role: "main" })).response
          .status,
      ).toBe(200);
      expect(secrets.load).toHaveBeenCalledTimes(1);
      const keyAccount = setup({ grok: true });
      vi.mocked(keyAccount.secrets.load).mockResolvedValue("invented-api-key");
      expect(
        (await keyAccount.call(procedure, procedure === "models/list" ? {} : { role: "main" }))
          .response.status,
      ).toBe(200);
      expect(keyAccount.secrets.load).toHaveBeenCalledTimes(1);
    },
  );

  it("checks the same Grok account list when an older client saves its default", async () => {
    const [offered, retired] = listPiCatalog().filter((entry) => entry.provider === "xai");
    const { call, prisma, roles } = setup({ grok: true });
    const save = async (modelId: string) =>
      (await call("models/setDefault", { provider: "xai", modelId })).response.status;
    expect(await save(offered!.id)).toBe(200);
    expect(await save(retired!.id)).toBe(400);
    expect(prisma.userModelPreference.upsert).not.toHaveBeenCalled();
    expect(roles()).toEqual([
      expect.objectContaining({
        position: 0,
        organizationConnectionId: "company-model-one",
        modelId: offered!.id,
      }),
    ]);
  });

  it("requires removal of a retired Grok backup before saving and refuses it as a new choice", async () => {
    const grok = listPiCatalog().filter((entry) => entry.provider === "xai");
    const backup = {
      provider: "xai",
      modelId: "grok-retired-in-fixture",
      credentialId: companyConnection,
    };
    const primary = { provider: "xai", modelId: grok[0]!.id, credentialId: companyConnection };
    const { call } = setup({
      grok: true,
      existing: [
        {
          provider: backup.provider,
          modelId: backup.modelId,
          organizationConnectionId: "company-model-one",
          userId: owner.userId,
          position: 0,
        },
      ],
    });
    expect(
      (await call("models/setRole", { role: "main", primary, backups: [backup] })).response.status,
    ).toBe(400);
    expect(
      (await call("models/setRole", { role: "main", primary, backups: [] })).response.status,
    ).toBe(200);
    expect((await call("models/setRole", { role: "main", primary: backup })).response.status).toBe(
      400,
    );
    expect(
      (
        await call("models/setRole", {
          role: "main",
          primary: { ...primary, modelId: grok[1]!.id },
        })
      ).response.status,
    ).toBe(400);
  });

  it("keeps the main model's effort when a list save repeats its primary", async () => {
    const [thinking, other] = listPiCatalog().filter(
      (entry) =>
        entry.provider === "openrouter" &&
        !entry.placeholder &&
        entry.thinkingLevels?.includes("high"),
    );
    const { call, prisma, roles } = setup({ grantedModelIds: [thinking!.id, other!.id] });
    const primary = { provider: thinking!.provider, modelId: thinking!.id };
    const first = await call("models/setRole", {
      role: "main",
      primary: { ...primary, thinkingLevel: "high" },
    });
    expect(first.response.status).toBe(200);
    const preferences = prisma.userModelPreference as unknown as {
      upsert: ReturnType<typeof vi.fn>;
    };
    preferences.upsert.mockClear();

    const backups = [{ provider: other!.provider, modelId: other!.id }];
    const { response } = await call("models/setRole", { role: "main", primary, backups });
    expect(response.status).toBe(200);

    expect((await response.json()).json.primary).toEqual({
      ...primary,
      credentialId: companyConnection,
      thinkingLevel: "high",
    });
    expect(roles()[0]).toMatchObject({ position: 0, thinkingLevel: "high" });
    // The main model lives only in its role; the connection's own choice is untouched.
    expect(preferences.upsert).not.toHaveBeenCalled();
  });

  it("serves a compatible main model from the company connection that enables it", async () => {
    const provider = "openai-compatible";
    const { call, prisma, roles } = setup({
      companyConnections: ["a", "b"].map((id) => ({
        id,
        provider,
        modelId: "model-" + id,
        granted: ["model-" + id],
        ciphertext: serializeModelSecret({
          kind: "openai_compatible",
          baseUrl: "http://127.0.0.1:11434/v1",
          enabledModelIds: ["model-" + id],
        }),
      })),
    });
    const primary = { provider, modelId: "model-b" };
    const rejected = await call("models/setRole", {
      role: "main",
      primary: { ...primary, credentialId: "organization:a" },
    });
    expect(rejected.response.status).toBe(400);
    const { response } = await call("models/setRole", { role: "main", primary });
    expect(response.status).toBe(200);
    expect((await response.json()).json.primary).toMatchObject({
      ...primary,
      credentialId: "organization:b",
    });
    expect(roles()[0]).toMatchObject({ position: 0, organizationConnectionId: "b" });
    expect(prisma.userModelPreference.upsert).not.toHaveBeenCalled();
  });

  it("retains backwards-compatible main backup storage", async () => {
    const { call } = setup();
    const backups = [{ provider: availableModel.provider, modelId: availableModel.id }];
    expect((await call("models/setRole", { role: "main", backups })).response.status).toBe(200);
    const legacy = await call("models/backups", {});
    expect((await legacy.response.json()).json).toEqual(
      backups.map((choice) => ({ ...choice, credentialId: "organization:company-model-one" })),
    );
  });
});

it("blocks a deployment-managed model without a company grant for both purposes", async () => {
  vi.stubEnv("PI_DEFAULT_PROVIDER", "openrouter");
  vi.stubEnv("OPENROUTER_API_KEY", "fake-hosted-key");
  try {
    const { call, prisma, roles } = setup({ credits: true });
    const primary = { provider: availableModel.provider, modelId: availableModel.id };
    const catalog = await call("models/forRole", { role: "main" });
    expect((await catalog.response.json()).json).not.toContainEqual(
      expect.objectContaining({ id: primary.modelId, managed: true }),
    );
    const main = await call("models/setRole", { role: "main", primary });
    expect(main.response.status).toBe(400);
    expect(roles()).toEqual([]);
    const preferences = prisma.userModelPreference as unknown as {
      upsert: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    expect(preferences.upsert).not.toHaveBeenCalled();
    expect(preferences.updateMany).not.toHaveBeenCalled();
    const approval = await call("models/setRole", { role: "approval", primary });
    expect(approval.response.status).toBe(400);
  } finally {
    vi.unstubAllEnvs();
  }
});

describe("operator model provider catalog policy", () => {
  afterEach(() => vi.unstubAllEnvs());

  // Koala fork (20/11/2026): a managed model outside KOALA_MODEL_PROVIDERS is one Koala Gateway
  // refuses (the deployment's key goes through the same check), so the pickers leave it out.
  it.each(["models/list", "models/forRole"])(
    "exposes no models in %s when there is no company grant, even with sign-in providers enabled",
    async (procedure) => {
      vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,xai:oauth");
      vi.stubEnv("PI_DEFAULT_PROVIDER", "openrouter");
      vi.stubEnv("OPENROUTER_API_KEY", "fake-hosted-key");
      const { call } = setup({ credits: true });
      const { response } = await call(
        procedure,
        procedure === "models/list" ? null : { role: "approval" },
      );
      expect(response.status).toBe(200);
      const { json } = await response.json();
      expect(
        [...new Set(json.map((entry: { provider: string }) => entry.provider))].sort(),
      ).toEqual([]);
      const setupMenu = await call("models/list", { purpose: "setup" });
      const providers = (await setupMenu.response.json()).json as Array<{
        provider: string;
        auth: string;
        signIn?: string;
      }>;
      for (const id of ["openai-codex", "xai"])
        expect(providers).toContainEqual(
          expect.objectContaining({ provider: id, auth: "oauth", signIn: expect.any(String) }),
        );
    },
  );

  it("hides subscription sign-in when only the provider API key is allowed", async () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:api-key");
    const { call } = setup();
    const { response } = await call("models/list", { purpose: "setup" });
    const { json } = await response.json();
    expect(json.length).toBeGreaterThan(0);
    expect(
      json.every(
        (entry: { provider: string; auth: string; signIn?: string; subscription?: boolean }) =>
          entry.provider === "xai" &&
          entry.auth === "api-key" &&
          !entry.signIn &&
          !entry.subscription,
      ),
    ).toBe(true);
  });

  it.each([undefined, "", " "])("preserves the unrestricted catalog for %j", async (value) => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", undefined);
    const { call } = setup();
    const baseline = await (await call("models/list", null)).response.json();
    vi.stubEnv("KOALA_MODEL_PROVIDERS", value);
    expect(await (await call("models/list", null)).response.json()).toEqual(baseline);
  });
});

// Koala fork (20/11/2026): Koala Gateway refuses the deployment's openrouter key when the
// allowlist names only xai, so the managed model is no longer a choice.
it("refuses a deployment-managed model Koala Gateway refuses under a personal-only allowlist", async () => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
  try {
    vi.stubEnv("PI_DEFAULT_PROVIDER", "openrouter");
    vi.stubEnv("OPENROUTER_API_KEY", "fake-hosted-key");
    const { call } = setup({ credits: true });
    const { response } = await call("models/setRole", {
      role: "main",
      primary: { provider: "openrouter", modelId: availableModel.id },
    });
    expect(response.status).toBe(400);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("leaves the configured openrouter deployment out of catalogs when Koala Gateway refuses it", async () => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
  try {
    vi.resetModules();
    const { createRouter: routerFactory } = await import("../router.js");
    const { call } = setup({
      routerFactory,
      deployment: { provider: "openrouter", model: availableModel.id },
    });
    for (const procedure of ["models/list", "models/forRole"]) {
      const { response } = await call(
        procedure,
        procedure === "models/list" ? null : { role: "main" },
      );
      const { json } = await response.json();
      expect(json).not.toContainEqual(expect.objectContaining({ provider: "openrouter" }));
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each(["local"])(
  "keeps the configured deployment provider %s outside company pickers without a grant",
  async (provider) => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
    try {
      vi.stubEnv("RAKAZO_LOCAL_MODELS", "qwen3");
      vi.resetModules();
      const { createRouter: routerFactory } = await import("../router.js");
      const { call } = setup({
        routerFactory,
        deployment: { provider, model: provider === "local" ? "qwen3" : availableModel.id },
      });
      for (const procedure of ["models/list", "models/forRole"]) {
        const { response } = await call(
          procedure,
          procedure === "models/list" ? null : { role: "main" },
        );
        const { json } = await response.json();
        expect(json).not.toContainEqual(expect.objectContaining({ provider }));
      }
    } finally {
      vi.unstubAllEnvs();
    }
  },
);

it("rejects a saved personal key even when the same provider is offered with subscription sign-in", async () => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,xai:oauth");
  try {
    const { call, prisma } = setup();
    const saved = {
      id: "xai-key",
      userPreferences: [],
      userId: owner.userId,
      provider: "xai",
      secretId: "secret-one",
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
    vi.mocked(prisma.userModelCredential.findMany).mockResolvedValue([saved] as never);
    const { response } = await call("models/setRole", {
      role: "main",
      primary: {
        provider: "xai",
        modelId: listPiCatalog().find((entry) => entry.provider === "xai" && !entry.placeholder)!
          .id,
      },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      json: {
        message: "Scegli un collegamento aziendale disponibile per questo modello.",
      },
    });
  } finally {
    vi.unstubAllEnvs();
  }
});
