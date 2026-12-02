import { isDeepStrictEqual } from "node:util";
import { RPCHandler } from "@orpc/server/fetch";
import {
  listPiCatalog,
  liveCatalogEntry,
  ProviderCatalogCache,
  resolveChatModelPreference,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { organizationModelConnectionIn } from "@rakazo/db";
import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { afterEach, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor: Actor = {
  userId: "alice",
  spaceId: "space",
  email: "alice@example.test",
  isDeploymentOwner: false,
};
const model = listPiCatalog().find(
  (m) => m.provider === "openrouter" && !m.placeholder && m.thinkingLevels?.includes("high"),
)!;
const choice = {
  provider: model.provider,
  modelId: model.id,
  credentialId: "organization:alice-connection",
  thinkingLevel: "high",
};
function setup(
  agentDefault: {
    modelProvider: string | null;
    modelId: string | null;
    thinkingLevel: string | null;
  } | null = null,
  connectionModel = model,
  providerCatalog?: RouterDeps["providerCatalog"],
  grantedModelIds = [connectionModel.id],
) {
  let rows: Array<Record<string, unknown>> = [];
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => row[key] === value);
  const table = {
    findFirst: vi.fn(async ({ where }) => rows.find((row) => matches(row, where)) ?? null),
    upsert: vi.fn(async ({ where, create, update }) => {
      const keys = Object.values(where)[0] as Record<string, unknown>;
      let row = rows.find((row) => matches(row, keys));
      if (row) Object.assign(row, update);
      else {
        row = { id: "pref", ...create };
        rows.push(row!);
      }
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }) => {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) Object.assign(row, data);
      return { count: found.length };
    }),
    deleteMany: vi.fn(async ({ where }) => {
      rows = rows.filter((row) => !matches(row, where));
      return { count: 1 };
    }),
  };
  const connection = {
    id: "alice-connection",
    userId: actor.userId,
    provider: connectionModel.provider,
    secretId: "secret",
    label: "Personale",
    userPreferences: [],
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
  function companyRows({
    where,
  }: {
    where: {
      organization?: unknown;
      id?: string;
      provider?: string;
      grantedModels?: { some: { modelId: string } };
    };
  }) {
    if (
      !isDeepStrictEqual(where.organization, organizationModelConnectionIn(actor).organization) ||
      (where.id && where.id !== connection.id) ||
      (where.provider && where.provider !== connection.provider) ||
      (where.grantedModels && !grantedModelIds.includes(where.grantedModels.some.modelId))
    )
      return [];
    return [
      {
        ...connection,
        organizationId: "azienda-a",
        modelId: connectionModel.id,
        grantedModels: grantedModelIds.map((modelId) => ({ modelId })),
        label: "Azienda A",
        ciphertext: "invented-key",
      },
    ];
  }
  const prisma = {
    chatModelPreference: table,
    bot: {
      findFirst: vi.fn(async ({ where }) =>
        where.id === "agent" && where.spaceId === actor.spaceId
          ? {
              id: "agent",
              name: "Legale",
              modelProvider: null,
              modelId: null,
              thinkingLevel: null,
              ...agentDefault,
            }
          : null,
      ),
      findMany: vi.fn(async () => []),
    },
    chatGroup: {
      findFirst: vi.fn(async ({ where }) =>
        where.id === "group" && where.spaceId === actor.spaceId
          ? {
              id: "group",
              name: "Gruppo",
              thread: { id: "group-thread" },
              members: [{ bot: { id: "one" } }, { bot: { id: "two" } }],
            }
          : null,
      ),
    },
    organizationModelConnection: {
      findMany: vi.fn(companyRows),
      findFirst: vi.fn(
        async (args: Parameters<typeof companyRows>[0]) => companyRows(args)[0] ?? null,
      ),
    },
    userModelCredential: {
      findMany: vi.fn(async ({ where }) => (where.userId === actor.userId ? [connection] : [])),
      findFirst: vi.fn(async ({ where }) =>
        where.userId === actor.userId && where.id === connection.id ? connection : null,
      ),
    },
    userModelPreference: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
    spaceMember: { findUnique: vi.fn(async () => null) },
    userModelRoleChoice: { findMany: vi.fn(async () => []) },
    spaceModelRoleChoice: { findMany: vi.fn(async () => []) },
    spaceSettingOverride: { findUnique: vi.fn(async () => null) },
    secret: {
      findMany: vi.fn(async () => [{ id: "secret", ciphertext: "invented-key" }]),
      findFirst: vi.fn(async () => ({ id: "secret", ciphertext: "invented-key" })),
    },
    routine: { findMany: vi.fn(async () => []) },
    deploymentSettings: { findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null) },
  } as unknown as PrismaClient;
  const deps = {
    prisma: withKoalaFullAccessFixture(prisma),
    providerCatalog,
    secrets: { load: vi.fn(async (text: string) => text) },
    env: {
      agentRuntime: "pi",
      deploymentModelConfigured: false,
      webOrigin: "http://example.test",
      screenProxySecret: "invented",
      sandboxProvider: "fake",
    },
    dataDir: "/tmp/koala-chat-model-fixture",
  } as unknown as RouterDeps;
  const handler = new RPCHandler(createRouter(deps));
  const call = async (method: string, input: unknown, user = actor) => {
    const { response } = await handler.handle(
      new Request(`http://example.test/rpc/chatModels/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: input }),
      }),
      { prefix: "/rpc", context: { actor: user } },
    );
    if (!response) throw new Error("missing RPC");
    return { status: response.status, data: (await response.json()).json };
  };
  return { call, table, rows: () => rows, prisma, secrets: deps.secrets };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("saves a personal agent preference without changing the agent or account default", async () => {
  const h = setup();
  expect((await h.call("set", { target: { botId: "agent" }, choice })).status).toBe(200);
  expect(h.rows()).toEqual([
    expect.objectContaining({ userId: "alice", botId: "agent", ...choice }),
  ]);
});
it("rejects a foreign connection and foreign target", async () => {
  const h = setup();
  expect(
    (
      await h.call("set", {
        target: { botId: "agent" },
        choice: { ...choice, credentialId: "bob-connection" },
      })
    ).status,
  ).toBe(400);
  expect((await h.call("set", { target: { botId: "foreign-agent" }, choice })).status).toBe(404);
  expect(h.rows()).toHaveLength(0);
});
it("rejects disabled providers and invalid effort before persisting", async () => {
  const h = setup();
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "google:api-key");
  expect((await h.call("set", { target: { botId: "agent" }, choice })).status).toBe(400);
  vi.unstubAllEnvs();
  const effort = ["minimal", "low", "medium", "high", "xhigh", "max"].find(
    (level) => !model.thinkingLevels!.includes(level as never),
  );
  expect(
    (
      await h.call("set", {
        target: { botId: "agent" },
        choice: { ...choice, thinkingLevel: effort },
      })
    ).status,
  ).toBe(400);
  expect(h.rows()).toHaveLength(0);
});
it("saves personal model and effort ahead of the agent, then restores its default", async () => {
  const h = setup({ modelProvider: "anthropic", modelId: "agent-model", thinkingLevel: "low" });
  const target = { botId: "agent" };
  expect((await h.call("set", { target, choice })).status).toBe(200);
  const menu = await h.call("get", { target });
  expect(menu.data.effective).toMatchObject(choice);
  expect(menu.data.defaultModel).toBeNull();
  expect(menu.data.defaultUnavailable).toBe(true);
  expect(menu.data.defaultFromAgent).toBe(true);
  expect(menu.data).not.toHaveProperty("pinned");
  expect(menu.data).not.toHaveProperty("effortFixed");
  expect(h.rows()).toEqual([expect.objectContaining(choice)]);
  expect((await h.call("set", { target, choice: null })).status).toBe(200);
  expect(h.rows()).toEqual([]);
  const reset = await h.call("get", { target });
  expect(reset.data.choice).toBeNull();
  expect(reset.data.effective).toEqual(menu.data.defaultModel);
});
it("lets the person change effort on the agent's own model", async () => {
  const h = setup({ modelProvider: model.provider, modelId: model.id, thinkingLevel: "low" });
  expect((await h.call("set", { target: { botId: "agent" }, choice })).status).toBe(200);
  expect((await h.call("get", { target: { botId: "agent" } })).data.effective).toMatchObject(
    choice,
  );
});
it("stores one preference per group and resets it to default", async () => {
  const h = setup();
  expect((await h.call("set", { target: { groupId: "group" }, choice })).status).toBe(200);
  expect((await h.call("set", { target: { groupId: "group" }, choice })).status).toBe(200);
  expect(h.rows()).toHaveLength(1);
  expect((await h.call("set", { target: { groupId: "group" }, choice: null })).status).toBe(200);
  expect(h.rows()).toHaveLength(0);
});
it("returns only the company connections available to this member and their effective choice", async () => {
  const h = setup();
  await h.call("set", { target: { botId: "agent" }, choice });
  const own = await h.call("get", { target: { botId: "agent" } });
  expect(own.status).toBe(200);
  expect(own.data.effective).toMatchObject({ modelId: model.id, thinkingLevel: "high" });
  expect(own.data.connections.map((connection: { id: string }) => connection.id)).toEqual([
    "organization:alice-connection",
  ]);
  const other = await h.call("get", { target: { botId: "agent" } }, { ...actor, userId: "bob" });
  expect(other.data.choice).toBeNull();
  expect(other.data.connections).toEqual([]);
});
it("keeps the selected ID when a connection disappears, until the person clears it", async () => {
  const h = setup();
  await h.call("set", { target: { botId: "agent" }, choice });
  vi.mocked(h.prisma.userModelCredential.findFirst).mockResolvedValue(null);
  vi.mocked(h.prisma.organizationModelConnection.findMany).mockResolvedValue([]);
  const first = await h.call("get", { target: { botId: "agent" } });
  expect(first.data.choice).toMatchObject({ modelId: model.id });
  expect(first.data.unavailableModel).toBe(model.label);
  await h.call("set", { target: { botId: "agent" }, choice: null });
  expect((await h.call("get", { target: { botId: "agent" } })).data.choice).toBeNull();
});
it("rejects a stale user's request and an ambiguous target", async () => {
  const h = setup();
  expect(
    (await h.call("set", { target: { botId: "agent" }, choice, expectedUserId: "bob" })).status,
  ).toBe(403);
  expect(
    (await h.call("set", { target: { botId: "agent", groupId: "group" }, choice })).status,
  ).toBe(400);
  expect(h.rows()).toHaveLength(0);
});
it("shows the account effort when the agent model follows that same model's default effort", async () => {
  const h = setup({ modelProvider: model.provider, modelId: model.id, thinkingLevel: null });
  vi.mocked(h.prisma.userModelRoleChoice.findMany).mockResolvedValue([
    {
      userId: actor.userId,
      role: "main",
      position: 0,
      ...choice,
      credentialId: null,
      organizationConnectionId: "alice-connection",
    },
  ] as never);
  const result = await h.call("get", { target: { botId: "agent" } });
  expect(result.status).toBe(200);
  expect(result.data.effective.thinkingLevel).toBe("high");
});

it("follows the exact default model when two models share the same company connection", async () => {
  const other = listPiCatalog().find(
    (entry) =>
      entry.provider === model.provider &&
      entry.id !== model.id &&
      !entry.placeholder &&
      entry.personalConnectionAllowed !== false &&
      entry.auth !== "oauth" &&
      entry.thinkingLevels?.includes("high"),
  )!;
  const h = setup(null, model, undefined, [model.id, other.id]);
  const target = { botId: "agent" };
  const initial = await h.call("get", { target });
  const choices = initial.data.connections.flatMap(
    (entry: { models: Array<{ modelId: string }> }) => entry.models,
  );
  expect(choices.map((entry: { modelId: string }) => entry.modelId).sort()).toEqual(
    [model.id, other.id].sort(),
  );
  const secondId = choices[1].modelId;
  vi.mocked(h.prisma.userModelRoleChoice.findMany).mockResolvedValue([
    {
      userId: actor.userId,
      role: "main",
      position: 0,
      provider: model.provider,
      modelId: secondId,
      thinkingLevel: "high",
      credentialId: null,
      organizationConnectionId: "alice-connection",
    },
  ] as never);
  const selected = await h.call("get", { target });
  expect(selected.status).toBe(200);
  expect(selected.data.effective).toMatchObject({
    modelId: secondId,
    credentialId: choice.credentialId,
    thinkingLevel: "high",
  });
});

it("marks the agent model unavailable when its company connection is missing", async () => {
  const h = setup({ modelProvider: model.provider, modelId: model.id, thinkingLevel: null });
  vi.mocked(h.prisma.organizationModelConnection.findMany).mockResolvedValue([]);
  vi.mocked(h.prisma.userModelCredential.findFirst).mockResolvedValue(null);
  const result = await h.call("get", { target: { botId: "agent" } });
  expect(result.status).toBe(200);
  expect(result.data.defaultFromAgent).toBe(true);
  expect(result.data.defaultUnavailable).toBe(true);
  expect(result.data.defaultModel).toBeNull();
  expect(result.data.effective).toBeNull();
});

it("does not cache connection material across menu requests", async () => {
  const h = setup();
  await h.call("set", { target: { botId: "agent" }, choice });
  vi.mocked(h.secrets.load).mockClear();
  expect((await h.call("get", { target: { botId: "agent" } })).status).toBe(200);
  const loads = vi.mocked(h.secrets.load).mock.calls.length;
  expect(loads).toBeGreaterThan(0);
  expect((await h.call("get", { target: { botId: "agent" } })).status).toBe(200);
  expect(h.secrets.load).toHaveBeenCalledTimes(loads * 2);
});

// Koala fork (20/11/2026): with the provider's live list available, an id only that list names
// is not offered: Koala Gateway would refuse it (fuori catalogo). The menu still offers and runs
// the catalog's own Grok model, live or offline.
it("keeps a Grok id only the provider's live list names out of the menu and the saves", async () => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
  vi.stubEnv("RAKAZO_LIVE_MODEL_CATALOG", "on");
  const grok = listPiCatalog().find(
    (m) => m.provider === "xai" && !m.placeholder && (m.auth === "oauth" || m.auth === "both"),
  )!;
  const modelId = "grok-koala-future-test";
  const fetch = vi.fn(async () =>
    Response.json({ models: [{ id: modelId, aliases: [grok.id] }, { id: grok.id }] }),
  );
  const h = setup(null, grok, new ProviderCatalogCache({ enabled: true, fetch }));
  vi.mocked(h.secrets.load).mockResolvedValue(
    JSON.stringify({
      kind: "oauth",
      credential: {
        type: "oauth",
        access: "invented",
        refresh: "invented-refresh",
        expires: Date.now() + 3600000,
      },
    }),
  );
  const menu = await h.call("get", { target: { botId: "agent" } });
  const offered = menu.data.connections.flatMap(
    (c: { models: Array<{ modelId: string }> }) => c.models,
  );
  expect(offered.map((m: { modelId: string }) => m.modelId)).not.toContain(modelId);
  expect(offered.map((m: { modelId: string }) => m.modelId)).toContain(grok.id);
  const refused = await h.call("set", {
    target: { botId: "agent" },
    choice: {
      provider: "xai",
      modelId,
      credentialId: "organization:alice-connection",
      thinkingLevel: null,
    },
  });
  expect(refused.status).toBe(400);
  expect(h.rows()).toEqual([]);
});
it("saves and runs the Grok model offered by the menu (offline)", async () => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
  vi.stubEnv("RAKAZO_LIVE_MODEL_CATALOG", "on");
  const grok = listPiCatalog().find(
    (m) => m.provider === "xai" && !m.placeholder && (m.auth === "oauth" || m.auth === "both"),
  )!;
  const modelId = grok.id;
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  const h = setup(null, grok, new ProviderCatalogCache({ enabled: true, fetch }));
  vi.mocked(h.secrets.load).mockResolvedValue(
    JSON.stringify({
      kind: "oauth",
      credential: {
        type: "oauth",
        access: "invented",
        refresh: "invented-refresh",
        expires: Date.now() + 3600000,
      },
    }),
  );
  const menu = await h.call("get", { target: { botId: "agent" } });
  expect(h.secrets.load).toHaveBeenCalledTimes(1);
  const offered = menu.data.connections
    .flatMap((c: { models: Array<{ modelId: string }> }) => c.models)
    .find((m: { modelId: string }) => m.modelId === modelId);
  expect(offered).toBeTruthy();
  const saved = {
    provider: grok.provider,
    modelId,
    credentialId: "organization:alice-connection",
    thinkingLevel: offered.thinkingLevel,
  };
  expect((await h.call("set", { target: { botId: "agent" }, choice: saved })).status).toBe(200);
  const bot = { modelProvider: null, modelId: null, thinkingLevel: null };
  expect(
    await resolveChatModelPreference(
      { prisma: h.prisma, secretStore: h.secrets },
      {
        run: { ...actor, ...bot, botId: "agent", trigger: "user" },
        bot,
        groupId: null,
        fromUser: true,
      },
    ),
  ).toMatchObject({ modelProvider: "xai", modelId });
  expect(fetch).not.toHaveBeenCalled();
});
it("retains an unavailable preferred model in the menu until Default is chosen", async () => {
  const h = setup();
  await h.call("set", { target: { botId: "agent" }, choice });
  h.rows()[0]!.modelId = "retired-embedding-model";
  const menu = await h.call("get", { target: { botId: "agent" } });
  expect(menu.data.choice?.modelId).toBe("retired-embedding-model");
  expect(menu.data.unavailableChoice).toMatchObject({
    modelId: "retired-embedding-model",
    name: model.label,
  });
  expect(h.table.updateMany).not.toHaveBeenCalled();
  expect((await h.call("set", { target: { botId: "agent" }, choice: null })).status).toBe(200);
  expect(h.rows()).toEqual([]);
});
it("uses personal effort when the agent only specifies effort", async () => {
  const h = setup({ modelProvider: null, modelId: null, thinkingLevel: "low" });
  await h.call("set", { target: { botId: "agent" }, choice });
  const menu = await h.call("get", { target: { botId: "agent" } });
  expect(menu.data.defaultFromAgent).toBe(false);
  expect(menu.data.effective).toMatchObject({ modelId: model.id, thinkingLevel: "high" });
});

it("rejects a provider-listed model that the company has not connected, in the menu, on save and on a run", async () => {
  const provider = "openai";
  const modelId = "gpt-koala-live-only-test";
  const bundled = listPiCatalog().filter((entry) => entry.provider === provider);
  expect(bundled.some((entry) => entry.id === modelId)).toBe(false);
  expect(liveCatalogEntry(provider, modelId)).toBeDefined();
  const probe = vi.fn(async () => [...bundled.map((entry) => entry.id), modelId]);
  const h = setup(null, bundled[0]!, new ProviderCatalogCache({ enabled: true, probe }));
  const target = { botId: "agent" };
  const before = await h.call("get", { target });
  expect(
    before.data.connections
      .flatMap((connection: { models: Array<{ modelId: string }> }) => connection.models)
      .map((model: { modelId: string }) => model.modelId),
  ).not.toContain(modelId);
  const choice = {
    provider,
    modelId,
    credentialId: "organization:alice-connection",
    thinkingLevel: null,
  };
  expect((await h.call("set", { target, choice })).status).toBe(400);
  const bot = { modelProvider: null, modelId: null, thinkingLevel: null };
  expect(
    await resolveChatModelPreference(
      { prisma: h.prisma, secretStore: h.secrets },
      {
        run: { ...actor, ...bot, botId: "agent", trigger: "user" },
        bot,
        groupId: null,
        fromUser: true,
      },
    ),
  ).toEqual(bot);
  expect(probe).not.toHaveBeenCalled();
});
it.each(
  [[], [{ bot: { id: "only-active-agent" } }], [{ bot: null }, { bot: { id: "remaining" } }]].map(
    (members) => ({ members }),
  ),
)(
  "rejects saving a group hidden by the product's active-member visibility rule: %j",
  async ({ members }) => {
    const h = setup();
    vi.mocked(h.prisma.chatGroup.findFirst).mockResolvedValue({
      id: "group",
      thread: { id: "thread" },
      members,
    } as never);
    expect((await h.call("set", { target: { groupId: "group" }, choice })).status).toBe(404);
    expect(h.rows()).toEqual([]);
  },
);
