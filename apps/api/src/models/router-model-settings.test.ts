import { RPCHandler } from "@orpc/server/fetch";
import { SecretStoreUnavailableError } from "@rakazo/adapter-kit";
import { listPiCatalog } from "@rakazo/adapters";
import { testCompanyModelRow } from "@rakazo/adapters/koala-access-executor-test-support";
import type { Actor, BillingStatus } from "@rakazo/contracts";
import { MAX_MODEL_SETTINGS_PER_CONNECTION, REPLY_QUOTE_MAX_LENGTH } from "@rakazo/contracts";
import { MODEL_REQUIRED_SEND_ERROR } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import * as koalaChats from "../koala-chats-target.js";
import type { RouterDeps } from "../router.js";
import type { RouterHandler } from "../router-test-support.js";
import { appHandler, createRouter, handle } from "../router-test-support.js";
import { createModelConnector, prepareModelReconnectSettings } from "./model-credentials.js";
import { owner, setupModelSettings } from "./model-settings.test-support.js";

describe("model setup gate", () => {
  function modelGateDeps(options: {
    agentRuntime: string;
    maxUploadSizeBytes?: number;
    maxAttachmentsPerMessage?: number;
    deploymentModelConfigured?: boolean;
    deploymentModelHostCredentials?: boolean;
    deploymentModelCredentialCipher?: string;
    savedDeploymentModel?: boolean;
    /** A default an admin saved with its key; "credits" saves it where credits ignore it. */
    adminDeploymentModel?: boolean | "credits";
    funding?: Pick<BillingStatus, "creditPurchasesEnabled" | "funding" | "balanceUsd">;
  }) {
    const prisma = {
      user: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          email: "user@rakazo.test",
          name: "Test User",
          avatarStyle: "robot",
          secrets: [],
        }),
      },
      // A bot that follows the main model.
      bot: {
        findFirst: vi.fn().mockResolvedValue({ id: "bot-1", thread: { id: "thread-1" } }),
        findMany: vi
          .fn()
          .mockResolvedValue([{ modelProvider: null, modelId: null, thinkingLevel: null }]),
      },
      userModelPreference: { findFirst: vi.fn().mockResolvedValue(null) },
      deploymentSettings: {
        findUnique: vi.fn().mockResolvedValue(
          options.adminDeploymentModel
            ? {
                deploymentModelProvider: "anthropic",
                deploymentModelId: "claude-sonnet-5",
                deploymentModelCredentialCipher: "sealed-admin-key",
                modelCreditsEnabled: options.adminDeploymentModel === "credits",
              }
            : options.deploymentModelCredentialCipher
              ? { deploymentModelCredentialCipher: options.deploymentModelCredentialCipher }
              : options.savedDeploymentModel
                ? { defaultModelProvider: "openrouter", defaultModelId: "saved-model" }
                : null,
        ),
      },
    } as unknown as PrismaClient;
    const deps = {
      prisma,
      billing: options.funding && { status: vi.fn().mockResolvedValue(options.funding) },
      env: {
        agentRuntime: options.agentRuntime,
        maxUploadSizeBytes: options.maxUploadSizeBytes,
        maxAttachmentsPerMessage: options.maxAttachmentsPerMessage,
        defaultProvider: "openrouter",
        defaultModel: "test-model",
        deploymentModelConfigured: options.deploymentModelConfigured,
        deploymentModelHostCredentials: options.deploymentModelHostCredentials,
        webOrigin: "http://127.0.0.1:5173",
        screenProxySecret: "fake-test-secret",
        sandboxProvider: "fake",
      },
      dataDir: "/tmp/rakazo-router-test",
    } as unknown as RouterDeps;
    const actor = {
      spaceId: "workspace-1",
      userId: "user-1",
      email: "user@rakazo.test",
      isDeploymentOwner: true,
    } satisfies Actor;
    return { actor, handler: appHandler(deps) };
  }

  async function call(handler: RouterHandler, actor: Actor, path: string, body: unknown) {
    const response = await handle(
      handler,
      new Request(`http://127.0.0.1/rpc/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: body }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    return response;
  }

  it("rejects Exact’s fallback replacement for an authenticated deployment owner", async () => {
    const { actor, handler } = modelGateDeps({ agentRuntime: "scripted" });
    const response = await call(handler, actor, "models/replaceFallback", {
      role: "main",
      key: "fallback",
      choice: { provider: "anthropic", modelId: "test-model" },
    });

    expect(response.status).toBe(403);
  });

  it.each([undefined, 8])(
    "advertises the effective attachment count (%s)",
    async (maxAttachmentsPerMessage) => {
      const { actor, handler } = modelGateDeps({
        agentRuntime: "scripted",
        maxAttachmentsPerMessage,
      });
      const response = await call(handler, actor, "me", null);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        json: { maxAttachmentsPerMessage: maxAttachmentsPerMessage ?? 4 },
      });
    },
  );

  it.each([undefined, 25 * 1024 * 1024])(
    "advertises the effective upload limit in me (%s)",
    async (maxUploadSizeBytes) => {
      const { actor, handler } = modelGateDeps({ agentRuntime: "scripted", maxUploadSizeBytes });
      const response = await call(handler, actor, "me", null);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        json: { maxUploadSizeBytes: maxUploadSizeBytes ?? 10 * 1024 * 1024 },
      });
    },
  );

  it("refuses to start a run when no model is configured", async () => {
    const { actor, handler } = modelGateDeps({ agentRuntime: "pi" });

    vi.spyOn(koalaChats, "koalaChatTarget").mockResolvedValueOnce({
      kind: "bot",
      botId: "bot-1",
      threadId: "thread-1",
      bot: { id: "bot-1" },
      readOnly: false,
    } as Awaited<ReturnType<typeof koalaChats.koalaChatTarget>>);
    const response = await call(handler, actor, "threads/send", {
      botId: "bot-1",
      text: "hello",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      json: expect.objectContaining({
        code: "BAD_REQUEST",
        message: "Connect a model to start a run.",
      }),
    });
  });

  it("does not require a model credential for the scripted test runtime", async () => {
    const { actor, handler } = modelGateDeps({ agentRuntime: "scripted" });

    const response = await call(handler, actor, "me", null);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      json: expect.objectContaining({ needsModel: false }),
    });
  });

  it("requires a company grant even when the deployment configured a model", async () => {
    const { actor, handler } = modelGateDeps({
      agentRuntime: "pi",
      deploymentModelConfigured: true,
    });

    const response = await call(handler, actor, "me", null);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      json: expect.objectContaining({
        needsModel: true,
        defaultProvider: null,
        defaultModel: null,
      }),
    });
  });

  it("keeps an unfunded deployment model out of Settings and offers to connect one from chat", async () => {
    const { actor, handler } = modelGateDeps({
      agentRuntime: "pi",
      deploymentModelConfigured: true,
      funding: { creditPurchasesEnabled: true, funding: "byok", balanceUsd: 0 },
    });
    const role = await call(handler, actor, "models/role", { role: "main", scope: "account" });
    expect(role.status).toBe(200);
    await expect(role.json()).resolves.toMatchObject({ json: { deploymentPrimary: null } });

    vi.spyOn(koalaChats, "koalaChatTarget").mockResolvedValueOnce({
      kind: "bot",
      botId: "bot-1",
      threadId: "thread-1",
      bot: { id: "bot-1" },
      readOnly: false,
    } as Awaited<ReturnType<typeof koalaChats.koalaChatTarget>>);
    const send = await call(handler, actor, "threads/send", { botId: "bot-1", text: "hello" });
    expect(send.status).toBe(400);
    await expect(send.json()).resolves.toMatchObject({
      json: { message: MODEL_REQUIRED_SEND_ERROR },
    });
  });

  it.each([false, true])(
    "hides an ungranted installation model even when the deployment can run it (%s)",
    async (deploymentModelConfigured) => {
      const { actor, handler } = modelGateDeps({
        agentRuntime: "pi",
        deploymentModelConfigured,
        savedDeploymentModel: true,
      });
      const role = await call(handler, actor, "models/role", { role: "main", scope: "account" });
      expect(role.status).toBe(200);
      await expect(role.json()).resolves.toMatchObject({
        json: {
          deploymentPrimary: null,
        },
      });
    },
  );

  it("withholds default connection information for host and key installations without a grant", async () => {
    const hostCredentials = modelGateDeps({
      agentRuntime: "pi",
      deploymentModelConfigured: true,
      deploymentModelHostCredentials: true,
    });
    const keyed = modelGateDeps({ agentRuntime: "pi", deploymentModelConfigured: true });

    const withHost = await call(hostCredentials.handler, hostCredentials.actor, "me", null);
    const withKey = await call(keyed.handler, keyed.actor, "me", null);

    await expect(withHost.json()).resolves.toEqual({
      json: expect.objectContaining({
        hostCredentialProvider: null,
        hostCredentialSource: null,
      }),
    });
    await expect(withKey.json()).resolves.toEqual({
      json: expect.objectContaining({ hostCredentialProvider: null, hostCredentialSource: null }),
    });
  });

  it("keeps the installation administrator’s private default outside the member’s choices", async () => {
    const { actor, handler } = modelGateDeps({ agentRuntime: "pi", adminDeploymentModel: true });

    const me = await call(handler, actor, "me", null);
    await expect(me.json()).resolves.toEqual({
      json: expect.objectContaining({
        needsModel: true,
        defaultProvider: null,
        defaultModel: null,
      }),
    });
    const role = await call(handler, actor, "models/role", { role: "main", scope: "account" });
    await expect(role.json()).resolves.toMatchObject({
      json: { deploymentPrimary: null },
    });
  });

  it("keeps host credentials out of the account when old credit settings exist", async () => {
    const { actor, handler } = modelGateDeps({
      agentRuntime: "pi",
      deploymentModelConfigured: true,
      deploymentModelHostCredentials: true,
      adminDeploymentModel: "credits",
    });
    const me = await call(handler, actor, "me", null);
    await expect(me.json()).resolves.toEqual({
      json: expect.objectContaining({
        defaultProvider: null,
        hostCredentialProvider: null,
      }),
    });
  });

  it.each([false, true])(
    "does not accept an unusable deployment cipher or fall back (environment: %s)",
    async (deploymentModelConfigured) => {
      const { actor, handler } = modelGateDeps({
        agentRuntime: "pi",
        deploymentModelCredentialCipher: "legacy-ciphertext",
        deploymentModelConfigured,
      });

      const response = await call(handler, actor, "me", null);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        json: expect.objectContaining({ needsModel: true }),
      });
    },
  );

  it("rejects a reply quote without a reply target", async () => {
    const { actor, handler } = modelGateDeps({ agentRuntime: "scripted" });

    const response = await call(handler, actor, "threads/send", {
      botId: "bot-1",
      text: "hello",
      replyQuote: "just this span",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      json: expect.objectContaining({
        data: expect.objectContaining({
          issues: expect.arrayContaining([expect.objectContaining({ path: ["replyQuote"] })]),
        }),
      }),
    });
  });

  it("rejects an over-length reply quote", async () => {
    const { actor, handler } = modelGateDeps({ agentRuntime: "scripted" });

    const response = await call(handler, actor, "threads/send", {
      botId: "bot-1",
      text: "hello",
      replyToMessageId: "parent-1",
      replyQuote: "x".repeat(REPLY_QUOTE_MAX_LENGTH + 1),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      json: expect.objectContaining({
        data: expect.objectContaining({
          issues: expect.arrayContaining([expect.objectContaining({ path: ["replyQuote"] })]),
        }),
      }),
    });
  });
});

describe("model settings", () => {
  const actor = {
    spaceId: "space-1",
    userId: "user-1",
    email: "user@rakazo.test",
    isDeploymentOwner: true,
  } satisfies Actor;

  it.each(["settings", "connection"])(
    "rejects a connection save when its source %s changes before commit",
    async (change) => {
      let secretId = "secret-original";
      let ciphertext = "sealed-original";
      const connection = () => ({ id: "connection-1", provider: "zai", secretId });
      const readSecret = vi.fn(async () => ({ ciphertext }));
      const create = vi.fn();
      const tx = {
        userModelCredential: { findFirst: vi.fn(async () => connection()) },
        secret: { findFirst: readSecret, create },
      };
      const deps = {
        prisma: {
          userModelCredential: { findFirst: vi.fn(async () => connection()) },
          secret: { findFirst: readSecret },
          $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
        },
        secrets: {
          load: vi.fn(async () =>
            JSON.stringify({
              kind: "api_key",
              key: "fake-original-key",
              models: { "model-fixture": { maxTokens: 2000 } },
            }),
          ),
          put: vi.fn(async () => {
            if (change === "settings") ciphertext = "sealed-new-settings";
            else secretId = "secret-new-connection";
            return { id: "secret-prepared", ciphertext: "sealed-stale-replacement" };
          }),
        },
        env: { defaultModel: "model-fixture" },
      } as unknown as RouterDeps;
      const connector = createModelConnector(deps, { read: vi.fn() } as never);
      await expect(
        connector.connectModelCredential(
          actor,
          { provider: "zai", credentialId: "connection-1", modelId: "model-fixture" },
          undefined,
        ),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(create).not.toHaveBeenCalled();
    },
  );

  function settingsDeps(stored: string, defaultModel = "served", provider = "zai") {
    let plaintext = stored;
    const tx = {
      space: { findUnique: vi.fn(async () => ({ organizationId: "invented-company" })) },
      member: { findFirst: vi.fn(async () => ({ role: "owner" })) },
      $queryRaw: vi.fn(async () => []),
      organizationModelConnection: {
        findFirst: vi.fn(async ({ where }: { where: { id: string; organizationId: string } }) =>
          where.id === "connection-1" && where.organizationId === "invented-company"
            ? {
                id: where.id,
                provider,
                modelId: defaultModel,
                enabledModelIds:
                  provider === "openai-compatible"
                    ? [defaultModel]
                    : ["glm-5.3-flashx", "model-new", "model-0"],
                secretId: "secret-1",
                ciphertext: "sealed",
              }
            : null,
        ),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      $executeRaw: vi.fn(async () => 0),
      secret: {
        findFirst: vi.fn(async () => ({ ciphertext: "sealed" })),
        update: vi.fn(async () => ({})),
      },
    };
    const deps = {
      prisma: {
        $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
        userModelCredential: {
          findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
            where.id === "connection-1"
              ? {
                  id: "connection-1",
                  secretId: "secret-1",
                  provider,
                  userPreferences: [{ modelId: defaultModel }],
                }
              : null,
          ),
        },
      },
      secrets: {
        load: vi.fn(async () => plaintext),
        put: vi.fn(async (next: string) => {
          plaintext = next;
          return { id: "secret-1", ciphertext: "sealed-again" };
        }),
      },
      env: {
        defaultProvider: "fake",
        defaultModel: "fake-model",
        webOrigin: "http://127.0.0.1:5173",
        screenProxySecret: "fake-test-secret",
        sandboxProvider: "fake",
        agentRuntime: "pi",
      },
    } as unknown as RouterDeps;
    const handler = appHandler(deps);
    const call = (body: unknown) =>
      handle(
        handler,
        new Request("http://127.0.0.1/rpc/models/saveModelSettings", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ json: body }),
        }),
        { prefix: "/rpc", context: { actor } },
      );
    return { deps, tx, call, stored: () => JSON.parse(plaintext) as Record<string, unknown> };
  }

  it("reports a secret store outage as unavailable and keeps settings it could not read", async () => {
    const { deps, call } = settingsDeps("sk-synthetic-key");
    deps.secrets.load = vi.fn(async () => {
      throw new SecretStoreUnavailableError();
    });
    expect(
      (
        await call({
          credentialId: "connection-1",
          modelId: "glm-5.3-flashx",
          settings: { images: true },
        })
      ).status,
    ).toBe(503);
    Object.assign(deps.prisma, {
      secret: { findFirst: vi.fn(async () => ({ ciphertext: "sealed" })) },
    });
    await expect(
      prepareModelReconnectSettings(deps, actor, { secretId: "secret-1" }),
    ).rejects.toBeInstanceOf(SecretStoreUnavailableError);
    deps.secrets.load = vi.fn(async () => "not json {");
    await expect(
      prepareModelReconnectSettings(deps, actor, { secretId: "secret-1" }),
    ).resolves.toEqual({
      settings: {},
      expectedSecret: { id: "secret-1", ciphertext: "sealed" },
    });
  });

  it("saves one model's settings on the connection without touching its key", async () => {
    const { tx, call, stored } = settingsDeps("sk-synthetic-key");
    const response = await call({
      credentialId: "connection-1",
      modelId: "glm-5.3-flashx",
      settings: { images: true, maxTokens: 8000 },
    });
    expect(response.status).toBe(200);
    expect(stored()).toEqual({
      kind: "api_key",
      key: "sk-synthetic-key",
      models: { "glm-5.3-flashx": { images: true, maxTokens: 8000 } },
    });
    expect(tx.organizationModelConnection.updateMany).toHaveBeenCalledWith({
      where: {
        id: "connection-1",
        organizationId: "invented-company",
        secretId: "secret-1",
        ciphertext: "sealed",
      },
      data: { secretId: "secret-1", ciphertext: "sealed-again" },
    });
    expect(tx.secret.update).not.toHaveBeenCalled();
  });

  it("rejects output-only overrides that fill the model's default context", async () => {
    const known = listPiCatalog().find((entry) => entry.provider === "zai" && entry.contextWindow)!;
    for (const input of [
      {
        provider: "zai",
        modelId: known.id,
        window: known.contextWindow!,
        secret: "sk-synthetic-key",
      },
      {
        provider: "openai-compatible",
        modelId: "served",
        window: 262144,
        secret: JSON.stringify({
          kind: "openai_compatible",
          apiKey: "fake-key",
          baseUrl: "https://example.com/v1",
        }),
      },
    ]) {
      const { call, deps } = settingsDeps(input.secret, input.modelId, input.provider);
      const response = await call({
        credentialId: "connection-1",
        modelId: input.modelId,
        settings: { maxTokens: input.window },
      });
      expect(response.status).toBe(400);
      expect(deps.secrets.put).not.toHaveBeenCalled();
    }
  });

  it("rejects a context-only override below the model's default output cap", async () => {
    const known = listPiCatalog().find(
      (entry) => entry.provider === "zai" && entry.contextWindow && entry.maxTokens,
    )!;
    for (const input of [
      { provider: "zai", modelId: known.id, secret: "sk-synthetic-key" },
      {
        provider: "openai-compatible",
        modelId: "served",
        secret: JSON.stringify({
          kind: "openai_compatible",
          apiKey: "fake-key",
          baseUrl: "https://example.com/v1",
        }),
      },
    ]) {
      const { call, deps } = settingsDeps(input.secret, input.modelId, input.provider);
      const response = await call({
        credentialId: "connection-1",
        modelId: input.modelId,
        settings: { contextWindow: 1 },
      });
      expect(response.status).toBe(400);
      expect(deps.secrets.put).not.toHaveBeenCalled();
    }
  });

  it("caps how many models on one connection keep their own settings", async () => {
    const models = Object.fromEntries(
      Array.from({ length: MAX_MODEL_SETTINGS_PER_CONNECTION }, (_, index) => [
        `model-${index}`,
        { images: true },
      ]),
    );
    const { call } = settingsDeps(
      JSON.stringify({ kind: "api_key", key: "sk-synthetic-key", models }),
    );
    expect(
      (
        await call({
          credentialId: "connection-1",
          modelId: "model-new",
          settings: { images: true },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call({
          credentialId: "connection-1",
          modelId: "model-0",
          settings: { maxTokens: 10 },
        })
      ).status,
    ).toBe(200);
    expect(
      (await call({ credentialId: "connection-1", modelId: "model-new", settings: {} })).status,
    ).toBe(200);
  });

  it("refuses another member's connection, a model the server does not serve, and no room for input", async () => {
    const compatible = JSON.stringify({
      kind: "openai_compatible",
      baseUrl: "https://models.example.test/v1",
      enabledModelIds: ["served"],
    });
    const { call } = settingsDeps(compatible);
    expect(
      (await call({ credentialId: "connection-2", modelId: "served", settings: {} })).status,
    ).toBe(404);
    expect(
      (
        await call({
          credentialId: "connection-1",
          modelId: "unlisted",
          settings: { images: true },
        })
      ).status,
    ).toBe(400);
    // Clearing a model that left the connection still works.
    expect(
      (await call({ credentialId: "connection-1", modelId: "unlisted", settings: {} })).status,
    ).toBe(200);
    expect(
      (
        await call({
          credentialId: "connection-1",
          modelId: "served",
          settings: { contextWindow: 1000, maxTokens: 1000 },
        })
      ).status,
    ).toBe(400);
  });
});

describe("model set default auth", () => {
  const luna = "gpt-6-luna";
  const spark = "gpt-5.3-codex-spark";
  const provider = "openai-codex";
  const connection = (id: string, models: string[], ciphertext?: string) => ({
    id,
    provider,
    modelId: models[0]!,
    granted: models,
    ciphertext:
      ciphertext ??
      JSON.stringify({
        type: "oauth",
        access: "invented-access",
        refresh: "invented-refresh",
        expires: Date.now() + 60_000,
        accountId: id,
      }),
  });
  const settings = (
    companyConnections: ReturnType<typeof connection>[],
    offered: string[] = [luna, spark],
  ) =>
    setupModelSettings({
      routerFactory: createRouter,
      credentialProvider: provider,
      companyConnections,
      codexCatalog: {
        read: vi.fn(async () =>
          offered.map((slug) => ({
            slug,
            reasoningEfforts: ["low", "medium", "high"],
            contextWindow: 272000,
            supportsImages: false,
            supportsFastTier: false,
          })),
        ),
      },
    });
  const choose = (f: ReturnType<typeof settings>, modelId: string) =>
    f.call("models/setDefault", { provider, modelId });

  it("binds Spark only to its named company grant in the live subscription catalog", async () => {
    const f = settings([connection("work", [luna]), connection("coding", [spark])]);
    expect((await choose(f, spark)).response.status).toBe(200);
    expect(f.roles()).toEqual([
      expect.objectContaining({
        organizationConnectionId: "coding",
        modelId: spark,
        credentialId: null,
      }),
    ]);
    expect(f.prisma.userModelPreference.upsert).not.toHaveBeenCalled();
    expect(f.prisma.secret.findFirst).not.toHaveBeenCalled();
    const removed = settings([connection("work", [luna])]);
    expect((await choose(removed, spark)).response.status).toBe(400);
    expect(removed.roles()).toEqual([]);
  });

  it("keeps the effort for the chosen connection when two grants offer the same model", async () => {
    const f = settings([connection("work", [luna]), connection("secondary", [luna])]);
    const role = (organizationConnectionId: string, position: number, thinkingLevel: string) => ({
      userId: owner.userId,
      role: "main",
      position,
      provider,
      modelId: luna,
      organizationConnectionId,
      thinkingLevel,
    });
    await f.userModelRoleChoice.createMany({
      data: [role("work", 0, "high"), role("secondary", 1, "low")],
    });
    const selected = (await choose(f, luna)).response;
    expect(selected.status, await selected.text()).toBe(200);
    expect(f.roles()).toContainEqual(
      expect.objectContaining({
        position: 0,
        organizationConnectionId: "work",
        thinkingLevel: "high",
      }),
    );
    expect(f.roles()).toContainEqual(
      expect.objectContaining({
        position: 1,
        organizationConnectionId: "secondary",
        thinkingLevel: "low",
      }),
    );
  });

  it("selecting a new company model preserves the other grant and leaves personal bindings untouched", async () => {
    const f = settings([connection("coding", [spark]), connection("work", [luna])]);
    expect((await choose(f, spark)).response.status).toBe(200);
    expect((await choose(f, luna)).response.status).toBe(200);
    expect(f.roles()).toEqual([
      expect.objectContaining({ position: 0, organizationConnectionId: "work", modelId: luna }),
    ]);
    const { response } = await f.call("models/forRole", { role: "main" });
    expect((await response.json()).json).toContainEqual(
      expect.objectContaining({ id: spark, credentialIds: ["organization:coding"] }),
    );
    expect(f.prisma.userModelPreference.upsert).not.toHaveBeenCalled();
  });

  it("keeps the working company model when an unrelated secret cannot be read", async () => {
    const f = settings([connection("broken", [spark], "unreadable"), connection("work", [luna])]);
    const load = vi.mocked(f.secrets.load);
    const decrypt = load.getMockImplementation()!;
    load.mockImplementation((...args) => {
      if (args[0] === "unreadable") throw new SecretStoreUnavailableError();
      return decrypt(...args);
    });
    expect((await choose(f, luna)).response.status).toBe(200);
    expect(f.roles()).toEqual([
      expect.objectContaining({ organizationConnectionId: "work", modelId: luna }),
    ]);
    expect((await choose(f, spark)).response.status).toBe(503);
    expect(f.roles()).toEqual([
      expect.objectContaining({ organizationConnectionId: "work", modelId: luna }),
    ]);
    expect(f.prisma.userModelPreference.upsert).not.toHaveBeenCalled();
  });
});

describe("bot model auth on save", () => {
  const actor = {
    spaceId: "workspace-1",
    userId: "user-1",
    email: "user@rakazo.test",
    isDeploymentOwner: true,
  } satisfies Actor;
  const spark = "gpt-5.3-codex-spark";
  const luna = "gpt-6-luna";
  const oauth = JSON.stringify({
    type: "oauth",
    access: "access-token",
    refresh: "refresh-token",
    expires: Date.now() + 60_000,
    accountId: "company-codex",
  });
  const apiKey = "sk-test-api-key-12345678";

  async function call(handler: RouterHandler, path: string, body: unknown) {
    const response = await handle(
      handler,
      new Request(`http://127.0.0.1/rpc/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: body }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    return response;
  }

  function storedBot(modelId: string) {
    const now = new Date("2026-01-01T00:00:00.000Z");
    return {
      id: "bot-1",
      spaceId: actor.spaceId,
      userId: actor.userId,
      name: "Ada",
      title: "",
      description: "",
      instructions: "",
      color: "ink",
      notifyOnFinish: true,
      pinned: false,
      position: 0,
      sectionId: null,
      archivedAt: null,
      parentBotId: null,
      memoryScope: null,
      createdAt: now,
      updatedAt: now,
      voiceId: null,
      autoSpeak: false,
      modelProvider: "openai-codex",
      modelId,
      thinkingLevel: null,
      teamChatAmbientEnabled: false,
      teamChatRules: "",
      webhookSecretId: null,
      spawnKey: null,
      thread: { id: "thread-1", reads: [], messages: [], runs: [] },
      computer: null,
      runs: [],
    };
  }

  function credentialRow(id: string, secretId: string) {
    return {
      id,
      userId: actor.userId,
      provider: "openai-codex",
      label: "ChatGPT",
      secretId,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
  }

  function saveDeps(options: {
    modelId: string;
    grantSpark?: boolean;
    preferences: (args: { where: { modelId?: string; credential?: { provider?: string } } }) => {
      credential: ReturnType<typeof credentialRow>;
      modelId: string;
    } | null;
  }) {
    const bot = storedBot(options.modelId);
    const preferenceFindFirst = vi.fn(options.preferences);
    const secretFindFirst = vi.fn(async (args: { where: { id?: string } }) => {
      if (args.where.id === "secret-api") {
        return { id: "secret-api", ciphertext: "cipher-api" };
      }
      if (args.where.id === "secret-oauth") {
        return { id: "secret-oauth", ciphertext: "cipher-oauth" };
      }
      return null;
    });
    const botUpdate = vi.fn(async () => ({
      id: bot.id,
      name: "Ada renamed",
      title: bot.title,
      description: bot.description,
    }));
    const tx = {
      $queryRaw: vi.fn(async () => []),
      bot: { update: botUpdate },
      thread: { update: vi.fn(async () => ({ nextEventSeq: 2 })) },
      event: { create: vi.fn(async () => ({ seq: 1 })) },
    };
    const grant = testCompanyModelRow(
      actor,
      {
        provider: "openai-codex",
        modelId: luna,
        otherGrantedModels: options.grantSpark ? [spark] : [],
      },
      { id: "company-secret", ciphertext: "cipher-oauth" },
      "company-codex",
    );
    const listGrants = vi.fn(grant.findMany);
    const prisma = {
      organizationModelConnection: { ...grant, findMany: listGrants },
      $queryRaw: vi.fn(async () => []),
      bot: {
        findFirst: vi.fn(async () => bot),
        findUnique: vi.fn(async () => bot),
        findMany: vi.fn(async () => [{ ...bot, name: "Ada renamed" }]),
        update: botUpdate,
      },
      userModelPreference: { findFirst: preferenceFindFirst },
      userModelCredential: { findFirst: vi.fn(async () => null) },
      secret: { findFirst: secretFindFirst },
      $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const read = vi.fn(async () =>
      [luna, spark].map((slug) => ({
        slug,
        reasoningEfforts: ["low", "medium", "high"],
        contextWindow: 272000,
        supportsImages: false,
        supportsFastTier: false,
      })),
    );
    const deps = {
      prisma,
      codexCatalog: { read },
      secrets: {
        load: (ciphertext: string) => (ciphertext === "cipher-oauth" ? oauth : apiKey),
      },
      events: { notify: vi.fn().mockResolvedValue(undefined) },
      env: {
        defaultProvider: "fake",
        defaultModel: "fake-model",
        webOrigin: "http://127.0.0.1:5173",
        screenProxySecret: "fake-test-secret",
        sandboxProvider: "fake",
      },
    } as unknown as RouterDeps;
    return {
      read,
      listGrants,
      preferenceFindFirst,
      secretFindFirst,
      botUpdate,
      handler: appHandler(deps),
    };
  }

  it("persists the daily check-in preference through the bot update route", async () => {
    const { botUpdate, handler } = saveDeps({ modelId: spark, preferences: () => null });
    const response = await call(handler, "bots/update", { botId: "bot-1", dailyCheckIns: false });
    expect(response.status).toBe(200);
    expect(botUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ dailyCheckIns: false }) }),
    );
  });

  it("saves a rename while resending an existing Spark override", async () => {
    const { preferenceFindFirst, secretFindFirst, botUpdate, handler } = saveDeps({
      modelId: spark,
      preferences: () => null,
    });

    const response = await call(handler, "bots/update", {
      botId: "bot-1",
      name: "Ada renamed",
      modelProvider: "openai-codex",
      modelId: spark,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      json: expect.objectContaining({ id: "bot-1", name: "Ada renamed", modelId: spark }),
    });
    expect(preferenceFindFirst).not.toHaveBeenCalled();
    expect(secretFindFirst).not.toHaveBeenCalled();
    expect(botUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Ada renamed", modelId: spark }),
      }),
    );
  });

  it("rejects Spark when the live account offers it but the company grants only Luna", async () => {
    const oauthCredential = credentialRow("cred-oauth", "secret-oauth");
    const { preferenceFindFirst, botUpdate, listGrants, handler } = saveDeps({
      modelId: luna,
      preferences: (args) => {
        if (args.where.modelId) return null;
        if (args.where.credential?.provider === "openai-codex") {
          return { credential: oauthCredential, modelId: luna };
        }
        return null;
      },
    });

    const response = await call(handler, "bots/update", {
      botId: "bot-1",
      modelProvider: "openai-codex",
      modelId: spark,
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      json: expect.objectContaining({
        code: "BAD_REQUEST",
        message: "Scegli un modello collegato dall’azienda.",
      }),
    });
    expect(listGrants).toHaveBeenCalled();
    expect(preferenceFindFirst).not.toHaveBeenCalled();
    expect(botUpdate).not.toHaveBeenCalled();
  });

  it("accepts Spark with a named company subscription grant even with an old personal preference", async () => {
    const apiCredential = credentialRow("cred-api", "secret-api");
    const oauthCredential = credentialRow("cred-oauth", "secret-oauth");
    const { secretFindFirst, preferenceFindFirst, read, handler } = saveDeps({
      modelId: luna,
      grantSpark: true,
      preferences: (args) => {
        if (args.where.modelId === spark) {
          return { credential: apiCredential, modelId: spark };
        }
        if (args.where.credential?.provider === "openai-codex") {
          return { credential: oauthCredential, modelId: luna };
        }
        return null;
      },
    });

    const response = await call(handler, "bots/update", {
      botId: "bot-1",
      modelProvider: "openai-codex",
      modelId: spark,
    });

    expect(response.status).toBe(200);
    expect(read).toHaveBeenCalledWith(
      "organization:company-codex",
      expect.objectContaining({ accountId: "company-codex" }),
      undefined,
    );
    expect(secretFindFirst).not.toHaveBeenCalled();
    expect(preferenceFindFirst).not.toHaveBeenCalled();
  });

  it("refuses running the bot's model on a connection the member does not have", async () => {
    const { botUpdate, handler } = saveDeps({ modelId: luna, preferences: () => null });

    const response = await call(handler, "bots/update", {
      botId: "bot-1",
      modelProvider: "openai-codex",
      modelId: luna,
      modelCredentialId: "someone-elses",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      json: expect.objectContaining({ message: "Scegli un modello collegato dall’azienda." }),
    });
    expect(botUpdate).not.toHaveBeenCalled();
  });

  it("undoes a chat-made settings change only while it still holds", async () => {
    const { botUpdate, handler } = saveDeps({ modelId: luna, preferences: () => null });
    const undo = { botId: "bot-1", autoSpeak: false, expectedSettings: { autoSpeak: true } };

    expect((await call(handler, "bots/update", undo)).status).toBe(200);
    expect(botUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "bot-1", autoSpeak: true },
        data: expect.objectContaining({ autoSpeak: false }),
      }),
    );

    botUpdate.mockRejectedValueOnce(Object.assign(new Error("No record"), { code: "P2025" }));
    const changed = await call(handler, "bots/update", undo);
    expect(changed.status).toBe(409);
    await expect(changed.json()).resolves.toEqual({
      json: expect.objectContaining({
        code: "CONFLICT",
        message: "Settings changed; review the current settings first.",
      }),
    });
  });
});
