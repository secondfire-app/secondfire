import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem, runAsTenant } from "../database/row-security.js";
import { seedKoalaAgentGrant } from "../koala-access-fixtures.test-support.js";
import { createKoalaChatsService } from "../koala-chats-service.js";
import { createThreadMessage } from "./messages.js";
import { countUnreadInboxChats, organizationsWithUnread } from "./unread-inbox-chats.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

describePostgres("unread inbox chat count (PostgreSQL)", () => {
  const suffix = randomUUID();
  const userId = `badge-user-${suffix}`;
  const otherUserId = `badge-peer-${suffix}`;
  const organizationIds = [`badge-org-${suffix}`, `badge-other-org-${suffix}`];
  const spaceIds = [0, 1, 2, 3].map((n) => `badge-space-${n}-${suffix}`);
  let prisma: PrismaClient;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    close = async () => {
      await prisma.$disconnect();
      await db.pool.end();
    };
    const fixture = asSystem(prisma);
    for (const id of [userId, otherUserId]) {
      await fixture.user.create({
        data: { id, name: "Badge fixture", email: `${id}@example.test`, emailVerified: false },
      });
    }
    for (const id of organizationIds) {
      await fixture.organization.create({
        data: { id, name: "Badge fixture", slug: id, createdAt: new Date() },
      });
      for (const member of [userId, otherUserId]) {
        await fixture.member.create({
          data: {
            id: randomUUID(),
            organizationId: id,
            userId: member,
            role: "member",
            createdAt: new Date(),
          },
        });
      }
    }
    for (const [index, id] of spaceIds.entries()) {
      const organizationId = organizationIds[index === 2 ? 1 : 0]!;
      await fixture.space.create({ data: { id, organizationId, name: "Badge fixture" } });
      for (const member of index === 3 ? [otherUserId] : [userId, otherUserId]) {
        await fixture.spaceMember.create({
          data: {
            id: randomUUID(),
            organizationId,
            spaceId: id,
            userId: member,
            createdAt: new Date(),
          },
        });
      }
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await asSystem(prisma).chatGroupMember.deleteMany({
      where: { group: { spaceId: { in: spaceIds } } },
    });
    await asSystem(prisma).organization.deleteMany({ where: { id: { in: organizationIds } } });
    await asSystem(prisma).user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
    await close();
  });

  // Unread for everyone in the Space, as a bot's reply leaves it.
  function readsFor(spaceId: string, unread: boolean) {
    if (!unread) return {};
    const members = spaceId === spaceIds[3] ? [otherUserId] : [userId, otherUserId];
    return {
      reads: { create: members.map((member) => ({ spaceId, userId: member, unread: true })) },
    };
  }

  async function bot(spaceId: string, owner = userId, unread = true, archived = false) {
    const created = await asSystem(prisma).bot.create({
      data: {
        spaceId,
        userId: owner,
        name: "Fixture",
        color: "blue",
        archivedAt: archived ? new Date() : null,
        thread: { create: { spaceId, userId: owner, ...readsFor(spaceId, unread) } },
      },
      include: { thread: true },
    });
    // Koala: both people are ordinary members; each bot is shared with everyone in its Space.
    await seedKoalaAgentGrant(prisma, { spaceId, botId: created.id });
    return created;
  }

  async function group(
    spaceId: string,
    active: number,
    unread = true,
    archived = false,
    owner = userId,
  ) {
    const members = await Promise.all([0, 1].map((i) => bot(spaceId, owner, false, i >= active)));
    await asSystem(prisma).chatGroup.create({
      data: {
        spaceId,
        userId: owner,
        name: "Fixture",
        archivedAt: archived ? new Date() : null,
        members: { create: members.map((member) => ({ botId: member.id })) },
        thread: { create: { spaceId, userId: owner, ...readsFor(spaceId, unread) } },
      },
    });
  }

  it("matches the inbox across member Spaces, including chats other members made", async () => {
    for (const spaceId of spaceIds.slice(0, 2)) {
      await bot(spaceId);
      await group(spaceId, 2);
    }
    const spaceId = spaceIds[0]!;
    await bot(spaceId, userId, false);
    await bot(spaceId, userId, true, true);
    await group(spaceId, 2, false);
    await group(spaceId, 2, true, true);
    await group(spaceId, 1);
    await group(spaceId, 0);
    await bot(spaceId, otherUserId);
    await group(spaceId, 2, true, false, otherUserId);
    const otherSpace = spaceIds[2]!;
    const otherBot = await bot(otherSpace, otherUserId);
    await bot(spaceIds[3]!);
    const externalBot = await bot(spaceId, userId, false);
    await asSystem(prisma).externalConversation.create({
      data: {
        provider: "fixture",
        workspaceId: suffix,
        externalKey: "fixture",
        conversationId: "fixture",
        spaceId,
        botId: externalBot.id,
        userId,
        thread: { create: { spaceId, userId, ...readsFor(spaceId, true) } },
      },
    });
    // Unread only for someone else: another member read it, or it was theirs to read.
    const readByThem = await bot(spaceId, userId, false);
    await asSystem(prisma).threadRead.create({
      data: { threadId: readByThem.thread!.id, spaceId, userId: otherUserId, unread: true },
    });
    // Snoozed until later: out of the inbox, so not counted. Woken: back, and counted.
    for (const snoozedUntil of [
      new Date(Date.now() + 60 * 60 * 1000),
      new Date(Date.now() - 1000),
    ]) {
      const snoozed = await bot(spaceId);
      await asSystem(prisma).threadRead.update({
        where: { threadId_userId: { threadId: snoozed.thread!.id, userId } },
        data: { snoozedUntil },
      });
    }
    await expect(
      runAsTenant({ spaceId, userId }, () => countUnreadInboxChats(prisma, { spaceId, userId })),
    ).resolves.toBe(7);
    // Another organization's chats count only there, like its Spaces in the sidebar.
    await expect(countUnreadInboxChats(prisma, { spaceId: spaceIds[2]!, userId })).resolves.toBe(1);
    // The guest loses company-wide activity even when its old unread row still exists.
    await asSystem(prisma).member.updateMany({
      where: { organizationId: organizationIds[1], userId },
      data: { role: "guest" },
    });
    await expect(countUnreadInboxChats(prisma, { spaceId, userId })).resolves.toBe(7);
    await expect(
      asSystem(prisma).threadRead.count({
        where: { threadId: otherBot.thread!.id, userId, unread: true },
      }),
    ).resolves.toBe(1);
    // A new conversation that names the guest appears in their inbox across organizations.
    await seedKoalaAgentGrant(prisma, { spaceId: otherSpace, botId: otherBot.id, userId });
    const colleague = { spaceId: otherSpace, userId: otherUserId };
    const named = await createKoalaChatsService(prisma).createShared(colleague, {
      botId: otherBot.id,
      clientNonce: randomUUID(),
      title: "Lettura inventata",
      people: [userId],
    });
    await runAsTenant(colleague, () =>
      createThreadMessage(prisma, {
        threadId: named.threadId,
        role: "user",
        authorUserId: otherUserId,
        blocks: [{ kind: "text", text: "Messaggio per l’ospite invitato." }],
      }),
    );
    await expect(countUnreadInboxChats(prisma, { spaceId, userId })).resolves.toBe(8);
  });

  it("names each organization with an unread chat, leaving out Spaces being deleted", async () => {
    const spaceId = spaceIds[2]!;
    const hasUnread = async () =>
      (await organizationsWithUnread(prisma, userId)).has(organizationIds[1]!);
    await bot(spaceId);
    expect(await hasUnread()).toBe(true);
    await asSystem(prisma).space.update({
      where: { id: spaceId },
      data: { deletingAt: new Date() },
    });
    expect(await hasUnread()).toBe(false);
    await asSystem(prisma).space.update({ where: { id: spaceId }, data: { deletingAt: null } });
  });
});
