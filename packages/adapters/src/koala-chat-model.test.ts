import type { PrismaClient } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readChatModelPreference,
  resolveChatModelPreference,
  validateChatModelChoice,
} from "./koala-chat-model.js";
import { selectConfiguredModel } from "./model-roles.js";
import { runModelChoice } from "./model-selection.js";
import { listPiCatalog } from "./pi-models.js";

const scope = { userId: "person-a", spaceId: "space-a" };
const model = listPiCatalog().find(
  (m) => m.provider === "openrouter" && !m.placeholder && m.thinkingLevels?.includes("high"),
)!;
const choice = {
  provider: model.provider,
  modelId: model.id,
  credentialId: "connection-a",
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
      credentialId: "connection-a",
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
    expect(selectConfiguredModel({ ...options, override: actual })).toEqual(
      selectConfiguredModel({ ...options, override: runModelChoice(run, bot) }),
    );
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
    "leaves %s runs unchanged",
    async (trigger) => {
      const deps = setup([saved()]);
      expect(
        await resolveChatModelPreference(deps, {
          run: { ...run, trigger },
          bot,
          groupId: null,
          fromUser: false,
        }),
      ).toEqual(bot);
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
  it("keeps an agent's pinned model ahead of the group preference", async () => {
    const pinned = { modelProvider: "anthropic", modelId: "pinned-model", thinkingLevel: "low" };
    expect(
      await resolveChatModelPreference(setup([saved({ botId: null, groupId: "group-a" })]), {
        run,
        bot: pinned,
        groupId: "group-a",
        fromUser: true,
      }),
    ).toEqual(pinned);
  });
  it("allows effort on the same pinned model unless the agent fixed effort too", async () => {
    const pinned = { modelProvider: model.provider, modelId: model.id, thinkingLevel: null };
    expect(
      await resolveChatModelPreference(setup([saved()]), {
        run,
        bot: pinned,
        groupId: null,
        fromUser: true,
      }),
    ).toMatchObject({ ...pinned, thinkingLevel: "high" });
    expect(
      await resolveChatModelPreference(setup([saved()]), {
        run,
        bot: { ...pinned, thinkingLevel: "low" },
        groupId: null,
        fromUser: true,
      }),
    ).toEqual({ ...pinned, thinkingLevel: "low" });
  });
  it("rejects a provider disabled by the installation on the server", async () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "google:api-key");
    await expect(validateChatModelChoice(setup(), scope, choice)).rejects.toThrow();
  });
  it("rejects effort unsupported by the selected model", async () => {
    const unsupported = ["minimal", "low", "medium", "high", "xhigh", "max"].find(
      (level) => !model.thinkingLevels!.includes(level as never),
    )!;
    await expect(
      validateChatModelChoice(setup(), scope, { ...choice, thinkingLevel: unsupported as "high" }),
    ).rejects.toThrow(/effort/i);
  });
  it("clears an unavailable preference and retains one notice for the next menu", async () => {
    const deps = setup([saved()], false);
    expect(
      await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
    ).toEqual(bot);
    expect(deps.rows[0]).toMatchObject({
      provider: null,
      modelId: null,
      thinkingLevel: null,
      credentialId: null,
      unavailableModel: model.label,
    });
    const state = await readChatModelPreference(deps, scope, { botId: run.botId });
    expect(state.choice).toBeNull();
    expect(state.unavailableModel).toBe(model.label);
    expect(state.noticeId).toBeTruthy();
  });
});
it("does not clear a preference on a temporary secret-store failure", async () => {
  const deps = setup([saved()]);
  deps.secretStore.load.mockRejectedValue(new Error("temporary store failure"));
  // The established secret loader distinguishes unreadable material from explicit revocation.
  // A transient store outage must never delete the person's choice.
  await readChatModelPreference(deps, scope, { botId: run.botId }).catch(() => undefined);
  expect(deps.rows[0]).toMatchObject({ modelId: model.id, credentialId: "connection-a" });
});
it("checks the exact subscription's live effort levels and retirement, including bundled models", async () => {
  const codex = listPiCatalog().find(
    (entry) =>
      entry.provider === "openai-codex" &&
      entry.thinkingLevels?.includes("high") &&
      !entry.id.includes("spark"),
  )!;
  const other = listPiCatalog().find(
    (entry) => entry.provider === "openai-codex" && entry.id !== codex.id,
  )!;
  const deps = setup();
  const plaintext = JSON.stringify({
    kind: "oauth",
    credential: {
      type: "oauth",
      access: "invented-token",
      refresh: "invented-refresh",
      expires: Date.now() + 3600_000,
      accountId: "invented-account",
    },
  });
  deps.secretStore.load.mockResolvedValue(plaintext);
  vi.mocked(deps.prisma.userModelCredential.findFirst).mockResolvedValue({
    id: "connection-a",
    userId: scope.userId,
    provider: "openai-codex",
    secretId: "secret-a",
    userPreferences: [],
  } as never);
  deps.prisma.secret.findMany = vi.fn(async () => [
    { id: "secret-a", ciphertext: plaintext },
  ]) as never;
  const read = vi.fn(async (_userId: string) => [
    { slug: codex.id, reasoningEfforts: ["low"], supportsFastTier: false },
  ]);
  const liveDeps = { ...deps, codexCatalog: { read } };
  const chosen = { ...choice, provider: "openai-codex", modelId: codex.id };
  await expect(validateChatModelChoice(liveDeps, scope, chosen)).rejects.toThrow(/effort/i);
  expect(
    await validateChatModelChoice(liveDeps, scope, { ...chosen, thinkingLevel: "low" }),
  ).toMatchObject({ thinkingLevels: ["low"] });
  read.mockResolvedValue([{ slug: other.id, reasoningEfforts: ["low"], supportsFastTier: false }]);
  await expect(
    validateChatModelChoice(liveDeps, scope, { ...chosen, thinkingLevel: "low" }),
  ).rejects.toThrow();
  expect(read.mock.calls.every(([userId]) => userId === scope.userId)).toBe(true);
});
