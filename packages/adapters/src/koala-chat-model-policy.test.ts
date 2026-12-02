import type { PrismaClient } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { afterEach, expect, it, vi } from "vitest";
import {
  readChatModelPreference,
  resolveChatModelPreference,
  validateChatModelChoice,
} from "./koala-chat-model.js";
import * as liveCatalog from "./runtime/pi/models/pi-live-catalog.js";
import { liveCatalogEntry } from "./runtime/pi/models/pi-live-catalog.js";
import { listPiCatalog } from "./runtime/pi/models/pi-models.js";

const scope = { userId: "person", spaceId: "space" };
const model = listPiCatalog().find(
  (m) => m.provider === "openrouter" && !m.placeholder && m.thinkingLevels?.includes("high"),
)!;
const bot = { modelProvider: null, modelId: null, thinkingLevel: null };
const run = { ...scope, ...bot, botId: "agent", trigger: "user" };
function fixture() {
  const row = {
    id: "preference",
    ...scope,
    botId: run.botId,
    provider: model.provider,
    modelId: model.id,
    credentialId: "organization:owned",
    thinkingLevel: "high",
    modelName: model.label,
    noticeId: null,
    unavailableModel: null,
  };
  const credential = {
    id: "owned",
    ...scope,
    provider: model.provider,
    secretId: "secret",
    userPreferences: [],
    defaultModel: null,
    thinkingLevel: null,
  };
  const granted = new Set([model.id]);
  const companyRows = vi.fn(async () => [
    {
      ...credential,
      modelId: model.id,
      ciphertext: "invented",
      grantedModels: [...granted].map((modelId) => ({ modelId })),
    },
  ]);
  const updateMany = vi.fn(async ({ data }) => {
    Object.assign(row, data);
    return { count: 1 };
  });
  const prisma = {
    chatModelPreference: { findFirst: vi.fn(async () => row), updateMany },
    organizationModelConnection: { findMany: companyRows },
    userModelCredential: {
      findFirst: vi.fn(async () => credential),
      findMany: vi.fn(async () => [credential]),
    },
    secret: { findFirst: vi.fn(async () => ({ id: "secret", ciphertext: "invented" })) },
  } as unknown as PrismaClient;
  return {
    prisma,
    secretStore: { load: vi.fn(async () => "invented") },
    catalog: [model],
    row,
    companyRows,
    granted,
    updateMany,
  };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("keeps a saved model with neither a bundled entry nor a local live description", async () => {
  const deps = fixture();
  deps.catalog = [];
  deps.row.modelId = "retired-embedding-model";
  expect(liveCatalogEntry(model.provider, deps.row.modelId)).toBeUndefined();
  expect(
    await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
  ).toMatchObject({ modelId: deps.row.modelId, unavailableReason: expect.any(String) });
  expect(deps.row.modelId).toBe("retired-embedding-model");
  expect(deps.updateMany).not.toHaveBeenCalled();
});
it("never writes during a run, even after its connection is removed; the menu also preserves the choice", async () => {
  const deps = fixture();
  deps.companyRows.mockResolvedValue([]);
  expect(
    await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
  ).toMatchObject({ modelId: deps.row.modelId, unavailableReason: expect.any(String) });
  expect(deps.updateMany).not.toHaveBeenCalled();
  const menu = await readChatModelPreference(deps, scope, { botId: run.botId });
  expect(menu).toMatchObject({ choice: { modelId: model.id }, unavailableModel: model.label });
  expect(menu.available).toBe(false);
  expect(deps.row.modelId).toBe(model.id);
});
it("clamps effort for the run without repairing the stored row", async () => {
  const deps = fixture();
  deps.row.thinkingLevel = "medium";
  deps.catalog = [{ ...model, thinkingLevels: ["low", "max"] }];
  expect(
    await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
  ).toMatchObject({ modelId: model.id, thinkingLevel: "low" });
  expect(deps.row.thinkingLevel).toBe("medium");
  expect(deps.updateMany).not.toHaveBeenCalled();
});
it.each([
  [undefined, null],
  [false, null],
  [true, "high"],
] as const)(
  "uses model reasoning settings %s, never saved effort as a capability",
  async (reasoning, expected) => {
    const deps = fixture();
    deps.row.modelId = "openai/gpt-5.99";
    deps.catalog = [];
    deps.secretStore.load.mockResolvedValue(
      JSON.stringify({
        kind: "api_key",
        key: "invented",
        ...(reasoning === undefined ? {} : { models: { [deps.row.modelId]: { reasoning } } }),
      }),
    );
    const described = liveCatalogEntry(model.provider, deps.row.modelId, { reasoning });
    expect(described).toBeDefined();
    deps.catalog = [described!];
    expect(
      await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
    ).toMatchObject({ unavailableReason: expect.any(String) });
    deps.granted.add(deps.row.modelId);
    expect(
      await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
    ).toMatchObject({ modelId: deps.row.modelId, thinkingLevel: expected });
    expect(deps.row.thinkingLevel).toBe("high");
    expect(deps.updateMany).not.toHaveBeenCalled();
  },
);
it("logs an unexpected error's name, never its message or secrets, before refusing the turn", async () => {
  const deps = fixture();
  const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => {});
  vi.mocked(deps.prisma.chatModelPreference.findFirst).mockRejectedValue(
    new TypeError("invented sensitive material"),
  );
  await expect(
    resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
  ).rejects.toThrow("Impossibile leggere");
  expect(warn).toHaveBeenCalledWith("Chat model preference unavailable", {
    errorName: "TypeError",
  });
  expect(JSON.stringify(warn.mock.calls)).not.toContain("invented sensitive material");
  expect(deps.updateMany).not.toHaveBeenCalled();
});
it("does not retain a secret failure between Koala calls or replace the supplied store", async () => {
  const deps = fixture();
  const store = deps.secretStore;
  store.load.mockRejectedValueOnce(new Error("temporary")).mockResolvedValue("invented");
  expect(
    await resolveChatModelPreference(deps, { run, bot, groupId: null, fromUser: true }),
  ).toMatchObject({ modelId: deps.row.modelId, unavailableReason: expect.any(String) });
  await expect(
    validateChatModelChoice(deps, scope, {
      provider: model.provider,
      modelId: model.id,
      credentialId: "organization:owned",
    }),
  ).resolves.toMatchObject({ modelId: model.id });
  expect(deps.secretStore).toBe(store);
  expect(store.load).toHaveBeenCalledTimes(2);
});

it("clamps personal effort to the chosen model instead of the agent effort without a write", async () => {
  const deps = fixture();
  deps.catalog = [{ ...model, thinkingLevels: ["low", "max"] }];
  const actual = await resolveChatModelPreference(deps, {
    run,
    bot: { ...bot, thinkingLevel: "medium" },
    groupId: null,
    fromUser: true,
  });
  expect(actual).toMatchObject({ modelId: model.id, thinkingLevel: "max" });
  expect(deps.row.thinkingLevel).toBe("high");
  expect(deps.updateMany).not.toHaveBeenCalled();
});

it("keeps a preference unavailable in the menu if its local descriptor throws", async () => {
  const deps = fixture();
  deps.row.modelId = "gpt-local-error-test";
  vi.spyOn(liveCatalog, "liveCatalogEntry").mockImplementation(() => {
    throw new TypeError("local catalog failure");
  });
  await expect(readChatModelPreference(deps, scope, { botId: run.botId })).resolves.toMatchObject({
    available: false,
    choice: { modelId: "gpt-local-error-test" },
  });
  expect(deps.updateMany).not.toHaveBeenCalled();
});
