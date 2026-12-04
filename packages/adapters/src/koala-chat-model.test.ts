import type { PrismaClient } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readChatModelPreference,
  resolveChatModelPreference,
  validateChatModelChoice,
} from "./koala-chat-model.js";
import { selectConfiguredModel } from "./models/model-roles.js";
import { providerCatalogCache } from "./runtime/pi/models/pi-live-catalog.js";
import { catalogProviderProbeBaseUrl, listPiCatalog } from "./runtime/pi/models/pi-models.js";

const scope = { userId: "person-a", spaceId: "space-a" };
const model = listPiCatalog().find(
  (m) => m.provider === "openrouter" && !m.placeholder && m.thinkingLevels?.includes("high"),
)!;
const choice = {
  provider: model.provider,
  modelId: model.id,
  credentialId: "organization:connection-a",
  thinkingLevel: "high" as const,
};
const bot = { modelProvider: null, modelId: null, thinkingLevel: null };
const run = { ...scope, ...bot, botId: "agent-a", trigger: "user", modelPinned: false };
function setup(rows: Array<Record<string, unknown>> = [], connected = true) {
  const credentials = [
    {
      id: "connection-a",
      userId: scope.userId,
      provider: model.provider,
      secretId: "secret-a",
      userPreferences: [],
      createdAt: new Date(0),
      updatedAt: new Date(0),
    },
  ];
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => row[key] === value);
  const table = {
    findFirst: vi.fn(async ({ where }) => rows.find((row) => matches(row, where)) ?? null),
    updateMany: vi.fn(async ({ where, data }) => {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) Object.assign(row, data);
      return { count: found.length };
    }),
  };
  const prisma = {
    chatModelPreference: table,
    organizationModelConnection: {
      findMany: vi.fn(async ({ where }) =>
        connected &&
        where.organization.AND.some(
          (clause: { spaces?: { some: { memberships: { some: { userId: string } } } } }) =>
            clause.spaces?.some?.memberships?.some?.userId === scope.userId,
        )
          ? credentials.map((row) => ({
              ...row,
              modelId: model.id,
              grantedModels: [{ modelId: model.id }],
              ciphertext: "invented-key",
              label: "Azienda A",
            }))
          : [],
      ),
    },
    userModelCredential: {
      findFirst: vi.fn(async ({ where }) =>
        connected
          ? (credentials.find((row) => row.id === where.id && row.userId === where.userId) ?? null)
          : null,
      ),
      findMany: vi.fn(async ({ where }) =>
        connected ? credentials.filter((row) => row.userId === where.userId) : [],
      ),
    },
    secret: {
      findFirst: vi.fn(async ({ where }) =>
        where.userId === scope.userId ? { id: "secret-a", ciphertext: "invented-key" } : null,
      ),
    },
    userModelPreference: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
  } as unknown as PrismaClient;
  return { prisma, secretStore: { load: vi.fn(async (value: string) => value) }, rows, table };
}
const saved = (extra: Record<string, unknown> = {}) => ({
  id: "preference-a",
  ...scope,
  botId: run.botId,
  groupId: null,
  ...choice,
  modelName: model.label,
  unavailableModel: null,
  noticeId: null,
  ...extra,
});
afterEach(() => vi.unstubAllEnvs());

describe("Koala personal chat model", () => {
  it("uses the person's chat preference ahead of account settings", async () => {
    const result = await resolveChatModelPreference(setup([saved()]), {
      run,
      bot,
      groupId: null,
      fromUser: true,
    });
    expect(result).toMatchObject({
      modelProvider: choice.provider,
      modelId: choice.modelId,
      thinkingLevel: "high",
      credentialId: "organization:connection-a",
    });
  });
  it("preserves the existing full model selection without a preference", async () => {
    const deps = setup();
    const actual = await resolveChatModelPreference(deps, {
      run,
      bot,
      groupId: null,
      fromUser: true,
    });
    const options = {
      overrideCredential: null,
      main: { ...choice, credential: { id: "main" } },
      defaults: {},
    } as unknown as Omit<Parameters<typeof selectConfiguredModel>[0], "override">;
    expect(actual).toEqual({ modelProvider: null, modelId: null, thinkingLevel: null });
    expect(selectConfiguredModel({ ...options, override: actual })).toEqual({
      provider: model.provider,
      id: model.id,
      credential: { id: "main" },
      connectionId: "organization:connection-a",
      thinkingLevel: "high",
    });
  });
  it("never reads another person's preference or credential", async () => {
    const deps = setup([saved({ userId: "person-b" })]);
    expect(
      await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
    ).toEqual(bot);
    expect(deps.prisma.userModelCredential.findFirst).not.toHaveBeenCalled();
    await expect(
      validateChatModelChoice(deps, { ...scope, userId: "person-b" }, choice),
    ).rejects.toThrow();
  });
  it.each(["routine", "bot_message", "spawn", "messaging"])(
    "leaves %s runs and agent effort unchanged",
    async (trigger) => {
      const agent = { modelProvider: "anthropic", modelId: "agent-model", thinkingLevel: "low" };
      const deps = setup([saved(), saved({ botId: null, groupId: "group-a" })]);
      for (const groupId of [null, "group-a"])
        expect(
          await resolveChatModelPreference(deps, {
            run: { ...run, trigger },
            bot: agent,
            groupId,
            fromUser: false,
          }),
        ).toEqual(agent);
      expect(deps.table.findFirst).not.toHaveBeenCalled();
    },
  );
  it("only applies a follow-up preference when the source is a person", async () => {
    const deps = setup([saved()]);
    expect(
      await resolveChatModelPreference(deps, {
        run: { ...run, trigger: "follow_up" },
        bot,
        groupId: null,
        fromUser: false,
      }),
    ).toEqual(bot);
    expect(
      await resolveChatModelPreference(deps, {
        run: { ...run, trigger: "follow_up" },
        bot,
        groupId: null,
        fromUser: true,
      }),
    ).toMatchObject({ modelId: model.id });
  });
  it("shares a group preference across agents and ignores their personal choices", async () => {
    const deps = setup([saved({ botId: null, groupId: "group-a" }), saved({ modelId: "wrong" })]);
    for (const botId of ["agent-a", "agent-b"])
      expect(
        await resolveChatModelPreference(deps, {
          run: { ...run, botId },
          bot,
          groupId: "group-a",
          fromUser: true,
        }),
      ).toMatchObject({ modelId: model.id });
  });
  const agentModel = { modelProvider: "anthropic", modelId: "agent-model", thinkingLevel: "low" };
  it.each([null, "group-a"])(
    "uses personal model and effort ahead of the agent in %s",
    async (groupId) => {
      const deps = setup([saved(groupId ? { botId: null, groupId } : {})]);
      const result = await resolveChatModelPreference(deps, {
        run,
        bot: agentModel,
        groupId,
        fromUser: true,
      });
      expect(result).toMatchObject({
        modelProvider: choice.provider,
        modelId: choice.modelId,
        thinkingLevel: "high",
        credentialId: "organization:connection-a",
      });
      expect(deps.table.updateMany).not.toHaveBeenCalled();
      expect(deps.rows[0]).toMatchObject(choice);
    },
  );
  it.each([null, "group-a"])(
    "keeps the agent model and effort without a preference in %s",
    async (groupId) => {
      const deps = setup();
      const actual = await resolveChatModelPreference(deps, {
        run,
        bot: agentModel,
        groupId,
        fromUser: true,
      });
      expect(actual).toEqual(agentModel);
      const options = {
        overrideCredential: { id: "agent-connection" },
        main: { ...choice, credential: { id: "main" } },
        defaults: {},
      } as unknown as Omit<Parameters<typeof selectConfiguredModel>[0], "override">;
      expect(selectConfiguredModel({ ...options, override: actual })).toEqual({
        provider: "anthropic",
        id: "agent-model",
        thinkingLevel: "low",
        credential: { id: "agent-connection" },
      });
    },
  );
  it.each([null, "group-a"])(
    "preserves an explicit run model and effort in %s",
    async (groupId) => {
      const deps = setup([saved(groupId ? { botId: null, groupId } : {})]);
      const explicit = {
        modelProvider: "openai",
        modelId: "explicit-run-model",
        thinkingLevel: "max",
      };
      expect(
        await resolveChatModelPreference(deps, {
          run: { ...run, ...explicit, modelPinned: true },
          bot: agentModel,
          groupId,
          fromUser: true,
        }),
      ).toEqual(explicit);
      expect(deps.table.findFirst).not.toHaveBeenCalled();
    },
  );
  it.each([false, true])(
    "retains the selected ID when the personal choice is unusable (connected %s)",
    async (connected) => {
      const deps = setup(
        [saved(connected ? { modelId: "retired-embedding-model" } : {})],
        connected,
      );
      expect(
        await resolveChatModelPreference(deps, {
          run,
          bot: agentModel,
          groupId: null,
          fromUser: true,
        }),
      ).toMatchObject({ modelId: deps.rows[0]!.modelId, unavailableReason: expect.any(String) });
      expect(deps.table.updateMany).not.toHaveBeenCalled();
    },
  );
  it("uses personal effort ahead of the same agent model's effort", async () => {
    expect(
      await resolveChatModelPreference(setup([saved()]), {
        run,
        bot: { modelProvider: model.provider, modelId: model.id, thinkingLevel: "low" },
        groupId: null,
        fromUser: true,
      }),
    ).toMatchObject({ modelId: model.id, thinkingLevel: "high" });
  });
  it("rejects a provider disabled by the installation on the server", async () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "google");
    await expect(validateChatModelChoice(setup(), scope, choice)).rejects.toThrow();
  });
  it("stops on the saved provider when a saved provider is no longer allowed", async () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "anthropic");
    const deps = setup([saved()]);
    expect(
      await resolveChatModelPreference(deps, {
        run,
        bot: agentModel,
        groupId: null,
        fromUser: true,
      }),
    ).toMatchObject({ modelId: model.id, unavailableReason: expect.any(String) });
    expect(deps.table.updateMany).not.toHaveBeenCalled();
  });
  it("rejects effort unsupported by the selected model", async () => {
    const unsupported = ["minimal", "low", "medium", "high", "xhigh", "max"].find(
      (level) => !model.thinkingLevels!.includes(level as never),
    )!;
    await expect(
      validateChatModelChoice(setup(), scope, { ...choice, thinkingLevel: unsupported as "high" }),
    ).rejects.toThrow(/effort/i);
  });
  it("preserves an unavailable choice while reading the menu", async () => {
    const deps = setup([saved()], false);
    const before = { ...deps.rows[0] };
    const state = await readChatModelPreference(deps, scope, { botId: run.botId });
    expect(state).toMatchObject({
      choice: { modelId: model.id },
      unavailableModel: model.label,
      available: false,
    });
    expect(deps.rows[0]).toEqual(before);
    expect(deps.table.updateMany).not.toHaveBeenCalled();
  });
});
it("does not clear a preference on a temporary secret-store failure", async () => {
  const deps = setup([saved()]);
  deps.secretStore.load.mockRejectedValue(new Error("temporary store failure"));
  // The established secret loader distinguishes unreadable material from explicit revocation.
  // A transient store outage must never delete the person's choice.
  await readChatModelPreference(deps, scope, { botId: run.botId }).catch(() => undefined);
  expect(deps.rows[0]).toMatchObject({
    modelId: model.id,
    credentialId: "organization:connection-a",
  });
});
it("validates effort against the same available catalog used by the menu", async () => {
  const deps = { ...setup(), catalog: [{ ...model, thinkingLevels: ["low" as const] }] };
  await expect(validateChatModelChoice(deps, scope, choice)).rejects.toThrow(/effort/i);
  await expect(
    validateChatModelChoice(deps, scope, { ...choice, thinkingLevel: "low" }),
  ).resolves.toMatchObject({ thinkingLevels: ["low"] });
});

function liveOnlyFixture() {
  const modelId = "gpt-5.99-codex";
  const known = listPiCatalog().find((entry) => entry.provider === "openai-codex")!;
  expect(listPiCatalog().some((entry) => entry.id === modelId)).toBe(false);
  const deps = setup([saved({ provider: "openai-codex", modelId })]);
  const credential = {
    id: "connection-a",
    userId: scope.userId,
    provider: "openai-codex",
    secretId: "secret-a",
    userPreferences: [],
  };
  const plaintext = JSON.stringify({
    kind: "oauth",
    credential: {
      type: "oauth",
      access: "invented",
      refresh: "invented-refresh",
      accountId: "invented-account",
      expires: Date.now() + 3600_000,
    },
  });
  vi.mocked(deps.prisma.userModelCredential.findFirst).mockResolvedValue(credential as never);
  vi.mocked(deps.prisma.secret.findFirst).mockResolvedValue({
    id: "secret-a",
    ciphertext: plaintext,
  } as never);
  deps.prisma.secret.findMany = vi.fn(async () => [
    { id: "secret-a", ciphertext: plaintext },
  ]) as never;
  deps.secretStore.load.mockResolvedValue(plaintext);
  const read = vi.fn(
    async (): Promise<
      Array<{ slug: string; reasoningEfforts: string[]; supportsFastTier: boolean }> | undefined
    > => [
      { slug: known.id, reasoningEfforts: ["low", "high"], supportsFastTier: false },
      { slug: modelId, reasoningEfforts: ["low", "high"], supportsFastTier: false },
    ],
  );
  return { ...deps, codexCatalog: { read }, modelId, known };
}
it("uses a saved live-only model describable locally even with a cold unavailable catalog", async () => {
  const deps = liveOnlyFixture();
  deps.codexCatalog.read.mockResolvedValue(undefined);
  await expect(
    resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
  ).resolves.toMatchObject({ modelProvider: "openai-codex", modelId: deps.modelId });
  expect(deps.codexCatalog.read).not.toHaveBeenCalled();
  expect(deps.rows[0]).toMatchObject({
    modelId: deps.modelId,
    thinkingLevel: "high",
    noticeId: null,
  });
  expect(deps.table.updateMany).not.toHaveBeenCalled();
});
it("keeps a live-only preference even when a supplied live catalog excludes it", async () => {
  const deps = liveOnlyFixture();
  deps.codexCatalog.read.mockResolvedValue([
    { slug: deps.known.id, reasoningEfforts: ["low"], supportsFastTier: false },
  ]);
  await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true });
  expect(deps.rows[0]).toMatchObject({ modelId: deps.modelId, unavailableModel: null });
  expect(deps.table.updateMany).not.toHaveBeenCalled();
  expect(deps.codexCatalog.read).not.toHaveBeenCalled();
});
it("uses the person's group preference for an agent handoff, but never outside a group", async () => {
  const deps = setup([saved({ botId: null, groupId: "group-a" })]);
  expect(
    await resolveChatModelPreference(deps, {
      run: { ...run, trigger: "follow_up" },
      bot,
      groupId: "group-a",
      fromUser: false,
    }),
  ).toMatchObject({ modelId: model.id, credentialId: "organization:connection-a" });
  expect(
    await resolveChatModelPreference(deps, {
      run: { ...run, trigger: "follow_up" },
      bot,
      groupId: null,
      fromUser: false,
    }),
  ).toEqual(bot);
  const agentDefault = { ...bot, modelProvider: "anthropic", modelId: "agent-model" };
  expect(
    await resolveChatModelPreference(deps, {
      run: { ...run, trigger: "follow_up" },
      bot: agentDefault,
      groupId: "group-a",
      fromUser: false,
    }),
  ).toMatchObject({
    modelId: model.id,
    thinkingLevel: "high",
    credentialId: "organization:connection-a",
  });
});
it("uses personal effort when the agent only specifies effort", async () => {
  const result = await resolveChatModelPreference(setup([saved()]), {
    run,
    bot: { ...bot, thinkingLevel: "low" },
    groupId: null,
    fromUser: true,
  });
  expect(result).toMatchObject({ modelId: model.id, thinkingLevel: "high" });
});
it("never overwrites a concurrent update on a menu read", async () => {
  const deps = setup([saved()], false);
  await readChatModelPreference(deps, scope, { botId: run.botId });
  expect(deps.table.findFirst).toHaveBeenCalledTimes(1);
  expect(deps.table.updateMany).not.toHaveBeenCalled();
});
it("loads a chosen credential and decrypts its secret only once for validation", async () => {
  const deps = setup();
  await validateChatModelChoice(deps, scope, choice);
  expect(deps.prisma.organizationModelConnection.findMany).toHaveBeenCalledTimes(1);
  expect(deps.prisma.userModelCredential.findFirst).not.toHaveBeenCalled();
  expect(deps.prisma.secret.findFirst).not.toHaveBeenCalled();
  expect(deps.secretStore.load).toHaveBeenCalledTimes(1);
});

it("uses a bundled preference without consulting the live provider catalog", async () => {
  const entry = listPiCatalog().find(
    (item) =>
      item.provider !== "openai-codex" &&
      !item.placeholder &&
      catalogProviderProbeBaseUrl(item.provider),
  )!;
  const deps = setup([saved({ provider: entry.provider, modelId: entry.id, thinkingLevel: null })]);
  vi.mocked(deps.prisma.userModelCredential.findFirst).mockResolvedValue({
    id: "connection-a",
    userId: scope.userId,
    provider: entry.provider,
    secretId: "secret-a",
    userPreferences: [],
  } as never);
  vi.stubEnv("RAKAZO_LIVE_MODEL_CATALOG", "on");
  const read = vi.spyOn(providerCatalogCache, "read").mockResolvedValue(undefined);
  try {
    expect(
      await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
    ).toMatchObject({ modelProvider: entry.provider, modelId: entry.id });
    expect(read).not.toHaveBeenCalled();
    expect(deps.table.updateMany).not.toHaveBeenCalled();
    expect(deps.rows[0]?.modelId).toBe(entry.id);
  } finally {
    read.mockRestore();
  }
});
it("does not require a secret store before a saved preference needs one", async () => {
  const deps = setup();
  await expect(
    resolveChatModelPreference(
      { ...deps, secretStore: undefined as never },
      { run, bot, groupId: null, fromUser: true },
    ),
  ).resolves.toEqual({ modelProvider: null, modelId: null, thinkingLevel: null });
  expect(deps.prisma.userModelCredential.findFirst).not.toHaveBeenCalled();
});
