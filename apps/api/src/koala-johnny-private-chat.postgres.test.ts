import { randomUUID } from "node:crypto";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  createKoalaChatsService,
  createThreadEvents,
  koalaAssertRunChat,
  koalaJohnnyMarkPerson,
  koalaJohnnyPassCase,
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
 * Koala fork, collaudo 21/11/2026, decision of the direction: Johnny answered a case from a
 * person's private chat with «Resource not found». He must not get the chat to read it: his
 * answer enters that chat through the open case, once, as his message, and wakes the agent in the
 * turn of the person whose chat it is. Invented people and agents, restricted runtime login.
 */
describe.skipIf(!enabled)(
  "Johnny answers a private chat's case without reading it (PostgreSQL)",
  () => {
    let prisma: PrismaClient;
    let system: PrismaClient;
    let close: () => Promise<void>;
    let person: Actor;
    let johnny: Actor;
    let botId: string;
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
          address: `johnny-private-chat-${randomUUID()}`,
        }),
      );
      botId = identity.botId;
      person = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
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
        spaceId: person.spaceId,
        botId,
        people: [person.userId, johnny.userId],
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
        env: {
          agentRuntime: "pi",
          deploymentModelConfigured: false,
          webOrigin: "http://x",
          koalaJohnnyEnabled: true,
        },
      } as unknown as RouterDeps;
    });
    afterEach(async () => {
      if (!person) return;
      await system.messagingIdentity.deleteMany({ where: { userId: person.userId } });
      await system.organization.deleteMany({ where: { id: person.spaceId } });
      await system.user.deleteMany({ where: { id: { in: [person.userId, johnny.userId] } } });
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
    const privateChatWithCase = async () => {
      const { threadId } = await createKoalaChatsService(prisma).create(person, {
        botId,
        clientNonce: randomUUID(),
      });
      const passed = await runAsTenant(person, () =>
        koalaJohnnyPassCase(prisma, person, {
          kind: "mention",
          chatThreadId: threadId,
          chatBotId: botId,
          summary: "@Johnny il computer non parte (prova inventata)",
          checked: "chat privata di prova",
        }),
      );
      return { threadId, caseId: passed.id };
    };
    /** What Johnny reads of the chat: the thread row, the person's words, the chat in his list. */
    const johnnyReads = async (threadId: string) => {
      const [threads, words, listed] = await runAsTenant(johnny, () =>
        Promise.all([
          prisma.thread.count({ where: { id: threadId } }),
          prisma.message.count({ where: { threadId, authorUserId: person.userId } }),
          createKoalaChatsService(prisma)
            .list(johnny, { botId })
            .then(({ chats }) => chats.filter((chat) => chat.threadId === threadId).length),
        ]),
      );
      const [access] = await system.$queryRaw<Array<{ full: boolean }>>`
      SELECT full_history AS full FROM koala_chats_access_rows(${johnny.userId}) WHERE thread_id=${threadId}`;
      const shares = await system.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM koala_chats_shares WHERE "threadId"=${threadId}`;
      return { threads, words, listed, full: access?.full === true, shares: shares.length };
    };
    const closedToJohnny = { threads: 0, words: 0, listed: 0, full: false, shares: 0 };

    it("never lets Johnny read the private chat, before or after his answer", async () => {
      const { threadId, caseId } = await privateChatWithCase();
      // The person's own words in the chat, which Johnny must never read.
      await runAsTenant(person, () =>
        prisma.message.create({
          data: {
            threadId,
            role: "user",
            authorUserId: person.userId,
            seq: 1,
            blocks: [{ kind: "text", text: "Dato riservato inventato." }],
          },
        }),
      );
      expect(await johnnyReads(threadId)).toEqual({ ...closedToJohnny, words: 0 });
      const answered = await call(johnny, "koalaJohnny/answer", {
        id: caseId,
        text: "Sono Johnny: riprova adesso (prova inventata).",
      });
      expect(answered.status).toBe(200);
      const body = ((await answered.json()) as { json: Record<string, unknown> }).json;
      // Nothing of the chat comes back: the message's id and whether the agent woke.
      expect(Object.keys(body).sort()).toEqual(["messageId", "ok", "woke"]);
      expect(body.woke).toBe(true);
      expect(await johnnyReads(threadId)).toEqual(closedToJohnny);
    });

    it("writes his answer once, in the case's chat, and wakes the agent in the person's turn", async () => {
      const { threadId, caseId } = await privateChatWithCase();
      const response = await call(johnny, "koalaJohnny/answer", {
        id: caseId,
        text: "Sono Johnny: riprova adesso (prova inventata).",
      });
      const { messageId } = ((await response.json()) as { json: { messageId: string } }).json;
      const message = await system.message.findUniqueOrThrow({ where: { id: messageId } });
      expect(message).toMatchObject({ threadId, role: "user", authorUserId: johnny.userId });
      const runs = await system.run.findMany({ where: { threadId } });
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({
        userId: person.userId,
        sourceMessageId: messageId,
        trigger: "user",
      });
      expect(enqueue).toHaveBeenCalled();
      // The worker runs it: the personal chat's barrier lets through this answer of the case only.
      const run = runs[0]!;
      await expect(
        runAsTenant(person, () => koalaAssertRunChat(prisma, run)),
      ).resolves.toBeUndefined();
      const words = await system.message.create({
        data: {
          threadId,
          role: "user",
          authorUserId: johnny.userId,
          seq: 50,
          blocks: [{ kind: "text", text: "Parole di Johnny senza caso (inventate)." }],
        },
      });
      const task = await system.task.create({
        data: {
          spaceId: person.spaceId,
          botId,
          threadId,
          userId: person.userId,
          prompt: "x",
          status: "queued",
        },
      });
      const forged = await system.run.create({
        data: {
          spaceId: person.spaceId,
          botId,
          threadId,
          taskId: task.id,
          userId: person.userId,
          status: "queued",
          trigger: "user",
          sourceMessageId: words.id,
        },
      });
      await expect(runAsTenant(person, () => koalaAssertRunChat(prisma, forged))).rejects.toThrow(
        /not found/i,
      );
      // Nor in anyone else's name: the turn belongs to the person whose chat it is.
      await expect(
        runAsTenant(johnny, () => koalaAssertRunChat(prisma, { ...run, userId: johnny.userId })),
      ).rejects.toThrow(/not found/i);
      const [closed] = await system.$queryRaw<Array<{ status: string; replyMessageRef: string }>>`
      SELECT status, "replyMessageRef" FROM koala_support_requests WHERE id=${caseId}`;
      expect(closed).toEqual({ status: "closed", replyMessageRef: messageId });
      // Only while the case is open: a second answer is refused and writes nothing.
      const again = await call(johnny, "koalaJohnny/answer", { id: caseId, text: "Di nuovo." });
      expect(again.status).not.toBe(200);
      // His answer and the forged words above: the refused answer wrote nothing.
      expect(await system.message.count({ where: { threadId, authorUserId: johnny.userId } })).toBe(
        2,
      );
    });

    it("refuses a member of the company who is not Johnny", async () => {
      const { caseId, threadId } = await privateChatWithCase();
      const space = await system.space.findUniqueOrThrow({ where: { id: person.spaceId } });
      const memberId = randomUUID();
      await system.user.create({
        data: { id: memberId, name: "Membro", email: `${memberId}@example.test` },
      });
      await seedKoalaCompanyMember(prisma, {
        spaceId: person.spaceId,
        organizationId: space.organizationId,
        userId: memberId,
        role: "member",
      });
      try {
        const member = { spaceId: person.spaceId, userId: memberId } as Actor;
        const refused = await call(member, "koalaJohnny/answer", { id: caseId, text: "x" });
        expect(refused.status).not.toBe(200);
        expect(await system.message.count({ where: { threadId } })).toBe(0);
        const [open] = await system.$queryRaw<Array<{ status: string }>>`
        SELECT status FROM koala_support_requests WHERE id=${caseId}`;
        expect(open?.status).toBe("open");
      } finally {
        await system.user.deleteMany({ where: { id: memberId } });
      }
    });
  },
);
