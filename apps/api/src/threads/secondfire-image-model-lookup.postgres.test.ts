import { randomUUID } from "node:crypto";
import type { Actor } from "@rakazo/contracts";
import { MODEL_IMAGE_INPUT_UNVERIFIED } from "@rakazo/core";
import { deferred } from "@rakazo/core/test-async";
import { asSystem, createDb, createOrganizationForUser, runAsTenant } from "@rakazo/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetDynamicCatalogStoreForTests,
  useDynamicCatalogStoreForTests,
} from "../../../../packages/adapters/src/runtime/pi/models/secondfire-dynamic-catalog.js";
import {
  catalogProcess,
  claudeOpus6,
  createCryptoAuthority,
} from "../../../../packages/adapters/src/runtime/pi/models/secondfire-dynamic-catalog.test-support.js";
import { sendThreadMessage } from "./thread-dispatch.js";
import type { ThreadTarget } from "./thread-target.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("a picture for a model nothing describes yet (PostgreSQL)", () => {
  const db = enabled ? createDb(process.env.DATABASE_URL!) : undefined!;
  const system = enabled ? asSystem(db.prisma) : undefined!;
  const releases = [{ version: "1.12.0", anthropic: claudeOpus6 }];
  let actor: Actor;
  let botId: string;
  let threadId: string;
  let artifactId: string;

  beforeEach(async () => {
    const userId = randomUUID();
    await system.user.create({
      data: { id: userId, name: "Sender", email: `${userId}@example.test`, emailVerified: true },
    });
    const { defaultSpaceId: spaceId } = await createOrganizationForUser(system, {
      userId,
      name: "Pictures",
    });
    actor = { userId, spaceId } as Actor;
    const secret = await system.secret.create({
      data: { userId, kind: "model", ciphertext: "fixture" },
    });
    await system.userModelCredential.create({
      data: { userId, provider: "anthropic", label: "Fixture", secretId: secret.id },
    });
    const bot = await system.bot.create({
      data: {
        spaceId,
        userId,
        name: "Reader",
        color: "ink",
        modelProvider: "anthropic",
        modelId: "claude-opus-6-0",
        thread: { create: { spaceId, userId } },
      },
      include: { thread: true },
    });
    botId = bot.id;
    threadId = bot.thread!.id;
    const artifact = await system.artifact.create({
      data: {
        spaceId,
        userId,
        botId,
        name: "picture.png",
        mimeType: "image/png",
        size: 4,
        hash: "fixture",
        storageKey: randomUUID(),
      },
    });
    artifactId = artifact.id;
  });

  afterEach(resetDynamicCatalogStoreForTests);
  afterAll(async () => {
    await db?.prisma.$disconnect();
    await db?.pool.end();
  });

  const send = () =>
    runAsTenant(actor, () =>
      sendThreadMessage(
        {
          prisma: db.prisma,
          sandbox: {} as never,
          events: { notify: vi.fn(async () => undefined) } as never,
          jobs: { enqueue: vi.fn(async () => undefined) } as never,
        },
        actor,
        { kind: "bot", botId, threadId, bot: { computer: null } } as ThreadTarget,
        {
          text: "What is this?",
          artifactIds: [artifactId],
          imageHandling: "confirm",
          clientNonce: randomUUID(),
        },
      ),
    );
  const saved = () => system.message.count({ where: { threadId } });

  it("holds no lock on the chat while npm answers, then sends once", async () => {
    const authority = createCryptoAuthority();
    const npm = catalogProcess(authority, releases).fetchImpl;
    const asked = deferred();
    const answer = deferred();
    useDynamicCatalogStoreForTests(
      catalogProcess(authority, releases, {
        fetchImpl: async (...request) => {
          asked.resolve();
          await answer.promise;
          return npm(...request);
        },
      }).store,
    );

    const sending = send();
    try {
      await Promise.race([asked.promise, sending]);
      await expect(
        system.$transaction(
          (tx) => tx.$queryRaw`SELECT id FROM threads WHERE id = ${threadId} FOR UPDATE NOWAIT`,
        ),
      ).resolves.toEqual([{ id: threadId }]);
    } finally {
      answer.resolve();
      await sending.catch(() => undefined);
    }

    await expect(sending).resolves.toMatchObject({ runId: expect.any(String) });
    expect(await saved()).toBe(1);
  });

  it("says the model could not be checked when npm does not answer, and saves nothing", async () => {
    useDynamicCatalogStoreForTests(
      catalogProcess(createCryptoAuthority(), releases, {
        fetchImpl: async () => {
          throw new Error("offline");
        },
      }).store,
    );

    await expect(send()).rejects.toMatchObject({
      code: "CONFLICT",
      message: MODEL_IMAGE_INPUT_UNVERIFIED,
      // The clients keep the draft and offer to send the picture as a file.
      data: { reason: "model_image_input_unsupported" },
    });
    expect(await saved()).toBe(0);
  });
});
