import { randomUUID } from "node:crypto";
import { RPCHandler } from "@orpc/server/fetch";
import {
  KOALA_JOHNNY_ANSWER_PURPOSE,
  koalaJohnnyModelOwner,
  koalaJohnnyOwnerModelRecords,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { MODEL_REQUIRED_SEND_ERROR } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  koalaJohnnyMarkPerson,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import {
  seedKoalaCompanyAdmin,
  seedKoalaCompanyMember,
  seedKoalaCompanyModel,
} from "@rakazo/db/koala-access-fixtures-test-support";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

/**
 * Koala fork, Johnny (20/11/2026), decision of the owner: Johnny has no model of his own. What he
 * writes wakes the agent when its owner can start a turn, and the turn runs on the owner's
 * models while staying Johnny's. Invented people and agents, restricted runtime login.
 */
describe.skipIf(!enabled)("Johnny's turns on the agent owner's models (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let owner: Actor;
  let johnny: Actor;
  let botId: string;
  let threadId: string;
  let deps: RouterDeps;
  const enqueue = vi.fn().mockResolvedValue(undefined);

  beforeAll(() => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    close = async () => {
      await prisma.$disconnect();
      await db.pool.end();
    };
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, {
        provider: "test",
        address: `johnny-owner-model-${randomUUID()}`,
      }),
    );
    botId = identity.botId;
    threadId = identity.threadId;
    owner = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
    const space = await system.space.findUniqueOrThrow({ where: { id: identity.spaceId } });
    const johnnyId = randomUUID();
    await system.user.create({
      data: { id: johnnyId, name: "Johnny", email: `${johnnyId}@example.test` },
    });
    await seedKoalaCompanyMember(prisma, {
      spaceId: identity.spaceId,
      organizationId: space.organizationId,
      userId: johnnyId,
      role: "member",
    });
    await seedKoalaCompanyAdmin(prisma, { spaceId: identity.spaceId, userId: johnnyId });
    johnny = { spaceId: identity.spaceId, userId: johnnyId } as Actor;
    await runAsTenant(johnny, () => koalaJohnnyMarkPerson(prisma, johnny));
    // The agent's owner chooses a company connection. Johnny's turn still needs its own grant.
    await seedKoalaCompanyModel(prisma, {
      spaceId: owner.spaceId,
      botId,
      people: [owner.userId, johnny.userId],
      provider: "openrouter",
      modelId: "openai/gpt-4o",
    });
    await system.bot.update({
      where: { id: botId },
      data: { modelProvider: "openrouter", modelId: "openai/gpt-4o" },
    });
    deps = {
      prisma,
      events: createThreadEvents(prisma),
      jobs: { enqueue, cancel: vi.fn(), close: async () => undefined },
      secrets: { load: vi.fn(async () => "chiave-di-prova-inventata") },
      sandbox: {},
      // Koala fork, unione 20/11/2026: Johnny exists only once the installation turns him on.
      env: {
        agentRuntime: "pi",
        deploymentModelConfigured: false,
        webOrigin: "http://x",
        koalaJohnnyEnabled: true,
      },
    } as unknown as RouterDeps;
  });
  afterEach(async () => {
    if (!owner) return;
    await system.messagingIdentity.deleteMany({ where: { userId: owner.userId } });
    await system.organization.deleteMany({ where: { id: owner.spaceId } });
    await system.user.deleteMany({ where: { id: { in: [owner.userId, johnny.userId] } } });
  });
  afterAll(async () => {
    await close?.();
  });

  const call = async (actor: Actor, path: string, input: Record<string, unknown>) => {
    const handler = new RPCHandler(createRouter(deps));
    const { response } = await handler.handle(
      new Request(`http://127.0.0.1/rpc/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: input }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    return response!;
  };
  const runs = () => system.run.findMany({ where: { botId }, orderBy: { createdAt: "asc" } });
  const chatOf = (thread: string) =>
    system.$queryRaw<Array<{ kind: string; ownerUserId: string }>>`
      SELECT kind, "ownerUserId" FROM koala_chats WHERE "threadId" = ${thread}`;

  it("wakes the agent with what Johnny writes, as Johnny's turn", async () => {
    const response = await call(johnny, "koalaJohnny/write", {
      chatId: botId,
      text: "Sono Johnny: riprova adesso.",
    });
    expect(response.status).toBe(200);
    const written = ((await response.json()) as { json: { messageId: string; woke: boolean } })
      .json;
    expect(written.woke).toBe(true);
    const [run] = await runs();
    expect(run).toMatchObject({
      userId: johnny.userId,
      sourceMessageId: written.messageId,
      trigger: "user",
    });
    expect(enqueue).toHaveBeenCalled();
    // Given the agent's id, Johnny writes in his own chat with the agent.
    expect(await chatOf(run!.threadId)).toEqual([{ kind: "personal", ownerUserId: johnny.userId }]);
    // The worker runs it on the owner's models: found as Johnny, read as the owner.
    const bot = await system.bot.findUniqueOrThrow({ where: { id: botId } });
    const modelOwner = await runAsTenant(johnny, () =>
      koalaJohnnyModelOwner({ prisma, koalaJohnnyEnabled: true }, run!, bot),
    );
    expect(modelOwner).toBe(owner.userId);
    // Koala fork, unione 20/11/2026: with Johnny off in the installation, no owner's models.
    expect(
      await runAsTenant(johnny, () => koalaJohnnyModelOwner({ prisma }, run!, bot)),
    ).toBeNull();
    const records = await runAsTenant(johnny, () =>
      koalaJohnnyOwnerModelRecords(
        { prisma, secretStore: deps.secrets } as never,
        { ...run!, modelPinned: false },
        modelOwner!,
        bot,
        null,
      ),
    );
    expect(records.modelRun.userId).toBe(owner.userId);
    expect(records.modelChoice).toMatchObject({ modelProvider: "openrouter" });
    const key = await system.organizationModelConnection.findFirstOrThrow({
      where: { organizationId: owner.spaceId },
    });
    expect(records.modelChoice.credentialId).toBe("organization:" + key.id);
    expect(records.overrideCredential).toBeNull();
    // In Johnny's own context the owner's connection stays invisible.
    expect(
      await runAsTenant(johnny, () =>
        prisma.userModelCredential.count({ where: { userId: owner.userId } }),
      ),
    ).toBe(0);
    expect(KOALA_JOHNNY_ANSWER_PURPOSE).toBe("risposta a Johnny");
  });

  it("writes in the agent's main chat when given that chat's id", async () => {
    const response = await call(johnny, "koalaJohnny/write", {
      chatId: threadId,
      text: "Sono Johnny, nella chat principale.",
    });
    const body = (await response.json()) as { json: { woke?: boolean; message?: string } };
    expect({ status: response.status, body: body.json }).toMatchObject({
      status: 200,
      body: { woke: true },
    });
    const [run] = await runs();
    expect(run).toMatchObject({ threadId, userId: johnny.userId });
  });

  it("starts Johnny's own sends from the app on the owner's models, and nobody else's", async () => {
    const sent = await call(johnny, "threads/send", {
      botId,
      threadId,
      text: "Ciao, sono Johnny.",
      clientNonce: randomUUID(),
    });
    expect(sent.status).toBe(200);
    expect(await runs()).toHaveLength(1);
    // The owner's own turn of another person is not Johnny's: no owner's models for it.
    const bot = await system.bot.findUniqueOrThrow({ where: { id: botId } });
    const [run] = await runs();
    expect(
      await runAsTenant(owner, () =>
        koalaJohnnyModelOwner(
          { prisma, koalaJohnnyEnabled: true },
          { ...run!, userId: owner.userId },
          bot,
        ),
      ),
    ).toBeNull();
  });

  // Koala fork, avvisi (21/11/2026): the server's notices for the whole team wake no agent.
  it("only leaves the words in the chat, waking nobody, when Johnny writes quietly", async () => {
    const response = await call(johnny, "koalaJohnny/write", {
      chatId: botId,
      text: "Koala è aggiornato.",
      quiet: true,
    });
    expect(response.status).toBe(200);
    const written = ((await response.json()) as { json: { messageId: string; woke: boolean } })
      .json;
    expect(written.woke).toBe(false);
    expect(await runs()).toHaveLength(0);
    expect(enqueue).not.toHaveBeenCalled();
    const message = await system.message.findUniqueOrThrow({ where: { id: written.messageId } });
    expect(message).toMatchObject({ role: "user", authorUserId: johnny.userId, runId: null });
  });

  it("il modello scelto dal proprietario richiede anche il permesso di Johnny e dell’agente", async () => {
    const [key] = await system.organizationModelConnection.findMany({
      where: { organizationId: owner.spaceId },
    });
    await runAsSystem(
      "test fixture: withdraw Johnny's named model grant",
      () =>
        prisma.$executeRaw`DELETE FROM koala_level_grants WHERE "spaceId"=${owner.spaceId} AND kind='model'
        AND resource=koala_model_resource(${key!.id},${key!.modelId}) AND recipient='person' AND who=${johnny.userId}`,
    );
    const response = await call(johnny, "koalaJohnny/write", {
      chatId: botId,
      text: "Domanda inventata.",
    });
    expect(response.status).toBe(200);
    expect((await response.json()).json.woke).toBe(false);
    expect(await runs()).toHaveLength(0);
  });
  it("only leaves the words in the chat when the owner cannot start a turn either", async () => {
    await system.organizationModelConnection.deleteMany({
      where: { organizationId: owner.spaceId },
    });
    await system.userModelCredential.create({
      data: {
        userId: owner.userId,
        provider: "openrouter",
        label: "Personale storica",
        secretId: "fittizio",
      },
    });
    const response = await call(johnny, "koalaJohnny/write", {
      chatId: botId,
      text: "Sono Johnny: nessun modello.",
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { json: { woke: boolean } }).json.woke).toBe(false);
    expect(await runs()).toHaveLength(0);
    const refused = await call(johnny, "threads/send", {
      botId,
      threadId,
      text: "Ciao.",
      clientNonce: randomUUID(),
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ json: { message: MODEL_REQUIRED_SEND_ERROR } });
  });
});
