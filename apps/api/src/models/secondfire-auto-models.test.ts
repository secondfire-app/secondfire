import type { Actor, MessageBlock } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  resetDynamicCatalogStoreForTests,
  useDynamicCatalogStoreForTests,
} from "../../../../packages/adapters/src/runtime/pi/models/secondfire-dynamic-catalog.js";
import {
  catalogProcess,
  claudeOpus6,
  createCryptoAuthority,
} from "../../../../packages/adapters/src/runtime/pi/models/secondfire-dynamic-catalog.test-support.js";
import { assertThreadImageInput } from "../threads/thread-image-admission.js";
import { owner, setupModelSettings } from "./model-settings.test-support.js";

const authority = createCryptoAuthority();
const opus6 = { provider: "anthropic", modelId: "claude-opus-6-0" };

/** Every test starts in an API process that has not looked at npm yet. */
beforeEach(() => {
  useDynamicCatalogStoreForTests(
    catalogProcess(authority, [{ version: "1.12.0", anthropic: claudeOpus6 }]).store,
  );
});
afterEach(resetDynamicCatalogStoreForTests);

it("saves a new model as the main one", async () => {
  const { call, roles } = setupModelSettings({ credentialProvider: "anthropic" });
  const { response } = await call("models/setRole", { role: "main", primary: opus6 });
  expect(await response.json()).not.toHaveProperty("json.message");
  expect(roles()).toMatchObject([opus6]);
});

it("fits a new model's thinking level to what its card supports", async () => {
  const { call, prisma } = setupModelSettings({ credentialProvider: "anthropic" });
  Object.assign(prisma.space, {
    findUniqueOrThrow: async () => ({ organization: { allowPersonalModels: true } }),
  });
  Object.assign(prisma, { $transaction: (work: (tx: unknown) => unknown) => work(prisma) });
  const { response } = await call("models/setDefault", { ...opus6, thinkingLevel: "minimal" });
  expect(await response.json()).not.toHaveProperty("json.message");
  expect(prisma.userModelPreference.upsert).toHaveBeenCalledWith(
    expect.objectContaining({
      update: expect.objectContaining({ modelId: opus6.modelId, thinkingLevel: "low" }),
    }),
  );
});

it("admits a picture for a new model that reads images", async () => {
  const prisma = {
    bot: {
      findFirst: async () => ({
        modelProvider: opus6.provider,
        modelId: opus6.modelId,
        thinkingLevel: "low",
      }),
    },
    spaceMember: { findUnique: async () => null },
    spaceSettingOverride: { findUnique: async () => null },
    userModelRoleChoice: { findMany: async () => [] },
    userModelPreference: { findFirst: async () => null },
    userModelCredential: {
      findFirst: async () => ({ id: "credential", provider: "anthropic", secretId: "secret" }),
    },
    deploymentSettings: { findUnique: async () => null },
  } as unknown as PrismaClient;
  await expect(
    assertThreadImageInput(prisma, owner as Actor, "bot", [{ kind: "image" }] as MessageBlock[]),
  ).resolves.toBeUndefined();
});
