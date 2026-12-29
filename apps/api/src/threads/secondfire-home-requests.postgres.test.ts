import { randomUUID } from "node:crypto";
import type { Actor } from "@secondfire/contracts";
import { readHomeRequests } from "@secondfire/core/secondfire-home";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createRepos,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listDashboardCards } from "./dashboard.js";

const url = process.env.DATABASE_URL;
describe.skipIf(!url || process.env.VERIFY_DATABASE !== "1")("Home requests (PostgreSQL)", () => {
  let reads = 0;
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let system: PrismaClient;
  beforeAll(() => {
    db = createDb(url!, { onQuerySuccess: () => reads++ });
    prisma = db.prisma;
    system = asSystem(prisma);
  });
  let identity: Awaited<ReturnType<typeof provisionMessagingIdentity>>;
  let owner: Actor;
  let member: Actor;
  beforeEach(async () => {
    identity = await runAsSystem("Home fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address: `home-${randomUUID()}` }),
    );
    owner = { ...identity, email: "owner@example.test", isDeploymentOwner: false };
    const id = randomUUID();
    member = { ...owner, userId: id, email: `${id}@example.test` };
    const { spaceId } = owner;
    await system.user.create({
      data: { id, email: member.email, name: "Team member", emailVerified: true },
    });
    await system.member.create({
      data: { id, organizationId: spaceId, userId: id, role: "member", createdAt: new Date() },
    });
  });
  afterEach(async () => {
    await system.messagingIdentity.deleteMany({ where: { userId: owner.userId } });
    await system.organization.deleteMany({ where: { id: owner.spaceId } });
    await system.user.deleteMany({ where: { id: { in: [owner.userId, member.userId] } } });
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await db.pool.end();
  });
  const read = (actor: Actor) =>
    runAsTenant(actor, () =>
      listDashboardCards(prisma, actor, { status: "pending", limit: 50, home: {} }),
    );

  const makeBot = (name: string) =>
    runAsTenant(owner, () =>
      createRepos(prisma).createBot(owner, {
        name,
        description: "",
        instructions: "",
        notifyOnFinish: false,
      }),
    );
  const stop = async (botId: string, threadId: string, userId: string) => {
    await system.run.create({
      data: {
        threadId,
        botId,
        spaceId: owner.spaceId,
        userId,
        prompt: "Pause",
        status: "waiting_takeover",
        trigger: "user",
      },
    });
    return { botId, threadId, groupId: null };
  };

  it("finds my request behind fifty for a colleague and leaves the ordinary queue intact", async () => {
    const { threadId, botId, spaceId } = identity;
    const run = async (userId: string) =>
      system.run.create({
        data: {
          threadId,
          botId,
          spaceId,
          userId,
          prompt: "Choose",
          status: "waiting_input",
          trigger: "user",
        },
      });
    const mine = await run(member.userId);
    const theirs = await run(owner.userId);
    const first = await createThreadMessage(system, {
      threadId,
      botId,
      role: "bot",
      runId: mine.id,
      blocks: [{ kind: "ask", text: "Member review", status: "pending" }],
    });
    await system.message.createMany({
      data: Array.from({ length: 50 }, (_, index) => ({
        threadId,
        botId,
        seq: first.seq + index + 1,
        role: "bot",
        runId: theirs.id,
        blocks: [{ kind: "ask", text: "Owner review", status: "pending" }],
      })),
    });
    const ordinary = await runAsTenant(member, () =>
      listDashboardCards(prisma, member, { status: "pending", limit: 50 }),
    );
    expect(ordinary.pendingCount).toBe(51);
    expect(ordinary.items.every((item) => !item.canAnswer)).toBe(true);
    const result = await read(member);
    expect(result.items.map((item) => item.messageId)).toEqual([first.id]);
    expect(result.pendingCount).toBe(1);
    expect(result.home).toEqual({ takeovers: [] });
  });

  it("finds my cards beyond the usual 500-message scan even when a page ends mid-tie", async () => {
    const { threadId, botId, spaceId } = identity;
    const second = await makeBot("Calendar");
    const third = await makeBot("Orders");
    const createdAt = new Date("2027-01-12T10:00:00Z");
    for (const thread of [
      { threadId, botId },
      { threadId: second.threadId!, botId: second.id },
      { threadId: third.threadId!, botId: third.id },
    ]) {
      const run = await system.run.create({
        data: {
          ...thread,
          spaceId,
          userId: owner.userId,
          prompt: "Choose",
          status: "waiting_input",
          trigger: "user",
        },
      });
      await system.message.createMany({
        data: Array.from({ length: 170 }, (_, index) => ({
          ...thread,
          seq: 100 + index,
          role: "bot",
          createdAt,
          runId: run.id,
          // Three chats share each sequence. The viewer’s cards span rows 100–102 and 508–510.
          blocks:
            index === 136 || index === 0
              ? [{ kind: "choice", question: "Choose a day", options: [] }]
              : [{ kind: "ask", text: "Owner review", status: "pending" }],
        })),
      });
    }
    const result = await readHomeRequests((before) =>
      runAsTenant(member, () =>
        listDashboardCards(prisma, member, { status: "pending", limit: 50, home: { before } }),
      ),
    );
    expect(result.pendingCount).toBe(6);
    expect(new Set(result.items.map((item) => item.messageId)).size).toBe(6);
    expect(new Set(result.items.map((item) => item.threadId))).toEqual(
      new Set([threadId, second.threadId, third.threadId]),
    );
  });

  it("reads only my visible computer requests in a fixed number of queries and honors revocation", async () => {
    const add = async (userId: string, name: string) => {
      const bot = await makeBot(name);
      return stop(bot.id, bot.threadId!, userId);
    };
    const mine = await add(member.userId, "Member");
    const theirs = await add(owner.userId, "Owner");
    reads = 0;
    const first = await read(member);
    const initial = reads;
    expect(first.home?.takeovers).toEqual([mine]);
    const others: string[] = [];
    for (let index = 1; index < 30; index++) {
      const current = await add(member.userId, `Team ${index}`);
      others.push(current.botId);
    }
    reads = 0;
    const all = await read(member);
    expect(all.home?.takeovers).toHaveLength(30);
    expect(reads).toBe(initial);
    await system.bot.update({ where: { id: mine.botId }, data: { access: "selected" } });
    reads = 0;
    const next = await read(member);
    expect(new Set(next.home?.takeovers.map((item) => item.botId))).toEqual(new Set(others));
    expect(reads).toBe(initial);
    expect((await read(owner)).home?.takeovers).toEqual([theirs]);
    await system.bot.updateMany({
      where: { id: { in: others } },
      data: { archivedAt: new Date() },
    });
    expect((await read(member)).home?.takeovers).toEqual([]);
  });

  it("keeps a private bot's requests in the member's current thread", async () => {
    const bot = await makeBot("Private notes");
    const { spaceId } = owner;
    await system.bot.update({ where: { id: bot.id }, data: { conversationMode: "private" } });
    const privateChat = (memberUserId: string) =>
      system.thread.create({
        data: { spaceId, userId: memberUserId, memberUserId, memberBotId: bot.id },
      });
    const mine = await privateChat(member.userId);
    const theirs = await privateChat(owner.userId);
    const expected = await stop(bot.id, mine.id, member.userId);
    await stop(bot.id, theirs.id, member.userId);
    await stop(bot.id, bot.threadId!, member.userId);
    const ask = {
      botId: bot.id,
      role: "bot" as const,
      blocks: [{ kind: "choice" as const, question: "Which day?", options: [] }],
    };
    for (const threadId of [mine.id, theirs.id, bot.threadId!]) {
      await createThreadMessage(system, { ...ask, threadId });
    }
    const result = await read(member);
    expect(result.home?.takeovers).toEqual([expected]);
    expect(result.items.map((item) => item.threadId)).toEqual([mine.id]);
    expect((await read(owner)).items.map((item) => item.threadId)).toEqual([theirs.id]);
  });
});
