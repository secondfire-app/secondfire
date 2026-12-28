import { randomUUID } from "node:crypto";
import type { Actor } from "@secondfire/contracts";
import {
  MODEL_IMAGE_INPUT_ERROR,
  MODEL_IMAGE_INPUT_UNVERIFIED,
  MODEL_REQUIRED_SEND_ERROR,
} from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import {
  asSystem,
  createDb,
  createOrganizationForUser,
  IsolationError,
  runAsTenant,
  setBotAccess,
} from "@secondfire/db";
import { pilotRuntimeWithPermissions, setDocumentLevel } from "@secondfire/secondfire/data-levels";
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
import type { RouterDeps } from "../router.js";
import { sendAsUser } from "./thread-send.js";

const TEXT_ONLY = { modelProvider: "openrouter", modelId: "deepseek/deepseek-v4-pro" };
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("a picture for a model nothing describes yet (PostgreSQL)", () => {
  const db = enabled ? createDb(process.env.DATABASE_URL!) : undefined!;
  const system = enabled ? asSystem(db.prisma) : undefined!;
  const releases = [{ version: "1.12.0", anthropic: claudeOpus6 }];
  let owner: Actor;
  let sender: Actor;
  let botId: string;
  let threadId: string;
  let artifactId: string;

  /** A person with their own Claude connection. */
  async function person(name: string) {
    const userId = randomUUID();
    await system.user.create({
      data: { id: userId, name, email: `${userId}@example.test`, emailVerified: true },
    });
    await connect(userId, "anthropic");
    return userId;
  }
  async function connect(userId: string, provider: string) {
    const secret = await system.secret.create({
      data: { userId, kind: "model", ciphertext: "fixture" },
    });
    await system.userModelCredential.create({
      data: { userId, provider, label: "Fixture", secretId: secret.id },
    });
  }

  beforeEach(async () => {
    const [ownerId, userId] = [await person("Owner"), await person("Sender")];
    const { defaultSpaceId: spaceId } = await createOrganizationForUser(system, {
      userId: ownerId,
      name: "Pictures",
    });
    const { organizationId } = await system.space.findUniqueOrThrow({ where: { id: spaceId } });
    // Joining the organization also joins its first Space.
    await system.member.create({
      data: { id: randomUUID(), organizationId, userId, role: "member", createdAt: new Date() },
    });
    owner = { userId: ownerId, spaceId } as Actor;
    sender = { userId, spaceId } as Actor;
    const bot = await system.bot.create({
      data: {
        spaceId,
        userId: ownerId,
        name: "Reader",
        color: "ink",
        modelProvider: "anthropic",
        modelId: "claude-opus-6-0",
        thread: { create: { spaceId, userId: ownerId } },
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

  afterEach(() => {
    vi.unstubAllEnvs();
    resetDynamicCatalogStoreForTests();
  });
  afterAll(async () => {
    await db?.prisma.$disconnect();
    await db?.pool.end();
  });

  const send = () =>
    runAsTenant(sender, () =>
      sendAsUser(
        {
          prisma: db.prisma,
          sandbox: {},
          events: { notify: vi.fn(async () => undefined) },
          jobs: { enqueue: vi.fn(async () => undefined) },
          secrets: { load: async () => "fixture" },
          env: { deploymentModelConfigured: false },
        } as unknown as RouterDeps,
        sender,
        {
          botId,
          text: "What is this?",
          artifactIds: [artifactId],
          imageHandling: "confirm",
          clientNonce: randomUUID(),
        },
      ),
    );
  const saved = async () => ({
    messages: await system.message.count({ where: { threadId } }),
    runs: await system.run.count({ where: { threadId } }),
  });

  /** Sends the picture, and changes something while npm is being asked about its model. */
  async function sendWhile(change: () => Promise<unknown>) {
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
      await Promise.race([
        asked.promise,
        sending.then(() => Promise.reject(new Error("The send did not wait for npm."))),
      ]);
      await change();
    } finally {
      answer.resolve();
      await sending.catch(() => undefined);
    }
    return sending;
  }

  it("holds no lock on the chat while npm answers, then sends once", async () => {
    const sent = await sendWhile(() =>
      expect(
        system.$transaction(
          (tx) => tx.$queryRaw`SELECT id FROM threads WHERE id = ${threadId} FOR UPDATE NOWAIT`,
        ),
      ).resolves.toEqual([{ id: threadId }]),
    );

    expect(sent).toMatchObject({ runId: expect.any(String) });
    expect(await saved()).toEqual({ messages: 1, runs: 1 });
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
    expect(await saved()).toEqual({ messages: 0, runs: 0 });
  });

  describe("checks again, once npm answered, what may have changed meanwhile", () => {
    const notFound = new IsolationError().message;

    it.each<[string, string, () => Promise<unknown>]>([
      [
        "the bot was restricted to other people",
        notFound,
        () =>
          runAsTenant(owner, () =>
            setBotAccess(db.prisma, owner, { botId, access: "selected", members: [] }),
          ),
      ],
      [
        "the bot was archived",
        notFound,
        () => system.bot.update({ where: { id: botId }, data: { archivedAt: new Date() } }),
      ],
      ["the bot was deleted", notFound, () => system.bot.delete({ where: { id: botId } })],
      [
        "the person left the Space",
        notFound,
        () =>
          system.spaceMember.delete({
            where: { spaceId_userId: { spaceId: sender.spaceId, userId: sender.userId } },
          }),
      ],
      [
        "the bot moved to a model that cannot see",
        MODEL_IMAGE_INPUT_ERROR,
        async () => {
          await connect(sender.userId, TEXT_ONLY.modelProvider);
          await system.bot.update({ where: { id: botId }, data: TEXT_ONLY });
        },
      ],
      [
        "the person's model was disconnected",
        MODEL_REQUIRED_SEND_ERROR,
        () => system.userModelCredential.deleteMany({ where: { userId: sender.userId } }),
      ],
    ])("%s", async (_change, message, change) => {
      await expect(sendWhile(change)).rejects.toThrow(message);
      expect(await saved()).toEqual({ messages: 0, runs: 0 });
    });

    it("the picture became reserved: the message is kept, and no outside model reads it", async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      const sent = await sendWhile(() =>
        runAsTenant(sender, () => setDocumentLevel(db.prisma, artifactId, "riservato")),
      );
      const message = await system.message.findFirstOrThrow({ where: { threadId } });
      const called = vi.fn();
      const runtime = {
        describe: () => ({}),
        abort: async () => {},
        async *run() {
          called();
          yield { type: "done" };
        },
      } as unknown as Parameters<typeof pilotRuntimeWithPermissions>[1];
      const turn = async () => {
        const events = pilotRuntimeWithPermissions(db.prisma, runtime).run(
          {
            botId,
            threadId,
            runId: sent.runId!,
            sourceMessageId: message.id,
            history: [],
            prompt: "What is this?",
            instructions: "",
            tools: [],
            model: { provider: "anthropic", id: "claude-opus-6-0", billing: "subscription" },
          } as never,
          { userId: sender.userId, spaceId: sender.spaceId } as never,
        );
        for await (const _event of events);
      };

      await expect(runAsTenant(sender, turn)).rejects.toThrow(
        "Il livello dei dati blocca questo modello.",
      );
      expect(called).not.toHaveBeenCalled();
    });
  });
});
