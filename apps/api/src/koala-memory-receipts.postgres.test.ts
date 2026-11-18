import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { createDb, runAsSystem, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";
import { resolveThreadTarget } from "./threads/thread-target.js";

const enabled = process.env.VERIFY_DATABASE === "1" && process.env.DATABASE_URL;
(enabled ? describe : describe.skip)("memory receipt API with restricted PostgreSQL", () => {
  const tag = `receipt-api-${process.pid}-${Date.now()}`;
  const ids = {
    person: tag,
    consultant: `${tag}-consultant`,
    space: tag,
    other: `${tag}-other`,
    bot: tag,
    secondBot: `${tag}-second`,
    chat: tag,
    hidden: `${tag}-hidden`,
    group: tag,
    groupChat: `${tag}-group`,
    archivedGroup: `${tag}-archived`,
    thinGroup: `${tag}-thin`,
  };
  let db: ReturnType<typeof createDb>;
  let directory: string;
  const actor = (userId = ids.person, spaceId = ids.space) => ({
    userId,
    spaceId,
    email: `${userId}@example.test`,
    isDeploymentOwner: false,
  });
  const system = <T>(fn: () => Promise<T>) => runAsSystem("invented receipt API fixture", fn);
  const api = (userId = ids.person, spaceId = ids.space) =>
    createRouterClient(
      createRouter({
        prisma: db.prisma,
        env: { memorySheets: { directory, spaceId: ids.space } },
      } as unknown as RouterDeps),
      { context: { actor: actor(userId, spaceId), sessionId: `${userId}-session` } },
    );
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "koala-receipt-pg-"));
    db = createDb(process.env.DATABASE_URL!);
    await system(async () => {
      const p = db.prisma;
      await p.organization.create({
        data: { id: tag, name: "Invented", slug: tag, createdAt: new Date() },
      });
      for (const userId of [ids.person, ids.consultant]) {
        await p.user.create({
          data: {
            id: userId,
            name: userId === ids.person ? "Invented Person" : "Invented Consultant",
            email: `${userId}@example.test`,
            emailVerified: true,
          },
        });
        await p.session.create({
          data: {
            id: `${userId}-session`,
            userId,
            token: `${userId}-invented-token`,
            expiresAt: new Date(Date.now() + 60_000),
          },
        });
      }
      await p.member.create({
        data: {
          id: tag,
          organizationId: tag,
          userId: ids.person,
          role: "member",
          createdAt: new Date(),
        },
      });
      for (const spaceId of [ids.space, ids.other]) {
        await p.space.create({ data: { id: spaceId, organizationId: tag, name: "Invented" } });
        await p.spaceMember.create({
          data: {
            id: `${spaceId}-member`,
            spaceId,
            organizationId: tag,
            userId: ids.person,
            role: "member",
            createdAt: new Date(),
          },
        });
      }
      await p.consultantAccount.create({ data: { userId: ids.consultant } });
      for (const botId of [ids.bot, ids.secondBot])
        await p.bot.create({
          data: {
            id: botId,
            spaceId: ids.space,
            userId: ids.person,
            name: "Invented Agent",
            color: "#000000",
          },
        });
      await p.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
        SELECT id || '-fixture-access', "spaceId", id, 'everyone', 'full' FROM bots WHERE "spaceId"=${ids.space}`;
      await p.thread.create({
        data: { id: ids.chat, spaceId: ids.space, userId: ids.person, botId: ids.bot },
      });
      await p.thread.create({
        data: { id: ids.hidden, spaceId: ids.space, userId: ids.person, helperBotId: ids.bot },
      });
      for (const groupId of [ids.group, ids.archivedGroup, ids.thinGroup]) {
        await p.chatGroup.create({
          data: {
            id: groupId,
            spaceId: ids.space,
            userId: ids.person,
            name: "Invented Group",
            archivedAt: groupId === ids.archivedGroup ? new Date() : null,
          },
        });
        await p.chatGroupMember.createMany({
          data: (groupId === ids.thinGroup ? [ids.bot] : [ids.bot, ids.secondBot]).map((botId) => ({
            groupId,
            botId,
          })),
        });
        await p.thread.create({
          data: { id: `${groupId}-group`, spaceId: ids.space, userId: ids.person, groupId },
        });
      }
      // Chat receipts name real messages; nonexistent references are intentionally redacted.
      for (const [messageId, threadId] of [
        ["visible-message", ids.chat],
        ["group-message", ids.groupChat],
      ] as const)
        await p.message.create({
          data: { id: messageId, threadId, seq: 1, role: "user", blocks: [] },
        });
      const base = {
        spaceId: ids.space,
        path: "Legale/Lezioni.md",
        botId: ids.bot,
        botName: "Invented Agent",
        userName: "Invented Person",
        toolName: "write",
        originType: "user",
      };
      await p.memoryReceipt.createMany({
        data: [
          {
            ...base,
            id: `${tag}-visible`,
            sourceThreadId: ids.chat,
            sourceMessageId: "visible-message",
          },
          {
            ...base,
            id: `${tag}-hidden`,
            sourceThreadId: ids.hidden,
            sourceMessageId: "hidden-message",
          },
          {
            ...base,
            id: `${tag}-group`,
            sourceThreadId: ids.groupChat,
            sourceMessageId: "group-message",
          },
          {
            ...base,
            id: `${tag}-archived`,
            sourceThreadId: `${ids.archivedGroup}-group`,
            sourceMessageId: "archived-message",
          },
          {
            ...base,
            id: `${tag}-thin`,
            sourceThreadId: `${ids.thinGroup}-group`,
            sourceMessageId: "thin-message",
          },
          {
            ...base,
            id: `${tag}-other`,
            spaceId: ids.other,
            userName: "Must not leak",
            sourceThreadId: "foreign-chat",
            sourceMessageId: "foreign-message",
          },
          {
            ...base,
            id: `${tag}-unknown`,
            path: "unknown.md",
            originType: "future_unlisted_trigger",
          },
        ],
      });
    });
  });
  afterAll(async () => {
    if (db) {
      await system(async () => {
        await db.prisma.organization.deleteMany({ where: { id: tag } });
        await db.prisma.user.deleteMany({ where: { id: { in: [ids.person, ids.consultant] } } });
      });
      await db.prisma.$disconnect();
      await db.pool.end();
    }
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  it("uses a non-admin login without RLS bypass", async () => {
    expect(
      (
        await db.pool.query(
          "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user",
        )
      ).rows,
    ).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });
  it.each(["legale/lezioni", "/legale/lezioni.md", "./legale//lezioni.md", "Legale/Lezioni.md"])(
    "finds the same sheet receipts from %s, never another space",
    async (path) => {
      const result = await api().memoryReceipts.list({ path });
      expect(result.receipts).toHaveLength(5);
      expect(JSON.stringify(result)).not.toContain("Must not leak");
      await expect(api(ids.person, ids.other).memoryReceipts.list({ path })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    },
  );
  it("makes one real visibility query and hides helper, archived and undersized group sources", async () => {
    await runAsTenant(actor(), async () => {
      await expect(
        resolveThreadTarget(
          db.prisma,
          actor(),
          { botId: ids.bot, threadId: ids.chat },
          { includeArchived: true },
        ),
      ).resolves.toMatchObject({ threadId: ids.chat });
      await expect(
        resolveThreadTarget(db.prisma, actor(), { groupId: ids.group }, { includeArchived: true }),
      ).resolves.toMatchObject({ threadId: ids.groupChat });
      for (const groupId of [ids.archivedGroup, ids.thinGroup])
        await expect(
          resolveThreadTarget(db.prisma, actor(), { groupId }, { includeArchived: true }),
        ).rejects.toThrow();
    });
    const query = vi.spyOn(db.prisma, "$queryRaw");
    try {
      const result = await api().memoryReceipts.list({ path: "legale/lezioni.md" });
      // Folder access, receipt rows, receipt facets and source visibility are batched independently.
      expect(query).toHaveBeenCalledTimes(4);
      for (const suffix of ["hidden", "archived", "thin"])
        expect(result.receipts.find((row) => row.id === `${tag}-${suffix}`)).toMatchObject({
          sourceThreadId: null,
          sourceMessageId: null,
        });
      expect(result.receipts.find((row) => row.id === `${tag}-visible`)).toMatchObject({
        botId: ids.bot,
        sourceThreadId: ids.chat,
        sourceMessageId: "visible-message",
      });
      expect(result.receipts.find((row) => row.id === `${tag}-group`)).toMatchObject({
        sourceThreadId: ids.groupChat,
        sourceMessageId: "group-message",
      });
      expect(JSON.stringify(result)).not.toMatch(
        /hidden-message|archived-message|thin-message|foreign-message/,
      );
    } finally {
      query.mockRestore();
    }
  });
  it("rejects a real consultant account before exposing receipts", async () => {
    await expect(
      api(ids.consultant).memoryReceipts.list({ path: "legale/lezioni.md" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("records real human file saves with startedByPerson and no agent", async () => {
    const client = api();
    const sheet = await client.memorySheets.write({
      path: "notes/saved.md",
      content: "# Invented",
      expectedRevision: null,
    });
    await client.memorySheets.write({
      path: sheet.path,
      content: "# Changed",
      expectedRevision: sheet.revision,
    });
    await expect(
      client.memorySheets.write({
        path: sheet.path,
        content: "# Conflict",
        expectedRevision: sheet.revision,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const rows = await runAsTenant(actor(), () =>
      db.prisma.memoryReceipt.findMany({ where: { path: "notes/saved.md" } }),
    );
    expect(rows).toHaveLength(2);
    for (const row of rows)
      expect(row).toMatchObject({
        userId: ids.person,
        userName: "Invented Person",
        botId: null,
        startedByPerson: true,
      });
    const result = await client.memoryReceipts.list({ path: "Notes/Saved" });
    expect(result.receipts).toHaveLength(2);
    for (const row of result.receipts)
      expect(row).toMatchObject({
        startedByPerson: true,
        originType: "person",
        routineName: null,
        sourceThreadId: null,
        sourceMessageId: null,
      });
  });
  it("normalizes Unicode NFC between a real sheet save and receipt lookup", async () => {
    const client = api();
    await client.memorySheets.write({
      path: "legale/caffe\u0301.md",
      content: "# Invented",
      expectedRevision: null,
    });
    for (const path of ["legale/caffe\u0301.md", "/Legale/Caffé"]) {
      expect((await client.memoryReceipts.list({ path })).receipts).toHaveLength(1);
    }
  });
  it("finds a dotted title with and without the Markdown suffix after a real save", async () => {
    const client = api();
    await client.memorySheets.write({
      path: "legale/verbale 12.03.md",
      content: "# Invented",
      expectedRevision: null,
    });
    for (const path of ["legale/verbale 12.03", "legale/verbale 12.03.md"])
      expect((await client.memoryReceipts.list({ path })).receipts).toHaveLength(1);
  });
  it.each([
    ["a_b.md", "axb.md"],
    ["100%.md", "100x.md"],
  ])("matches literal file name %s without wildcard expansion", async (literal, other) => {
    const client = api();
    for (const name of [literal, other])
      await client.memorySheets.write({
        path: `literal/${name}`,
        content: "# Invented",
        expectedRevision: null,
      });
    expect(
      (await client.memoryReceipts.list({ path: `Literal/${literal}` })).receipts,
    ).toHaveLength(1);
  });
  it("returns only the latest 20 receipts in descending date and id order", async () => {
    await system(() =>
      db.prisma.memoryReceipt.createMany({
        data: Array.from({ length: 25 }, (_, n) => ({
          id: `${tag}-limit-${String(n).padStart(2, "0")}`,
          spaceId: ids.space,
          path: "limits.md",
          toolName: "write",
          originType: "user",
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, Math.floor(n / 2))),
        })),
      }),
    );
    const result = await api().memoryReceipts.list({ path: "limits" });
    expect(result.receipts).toHaveLength(20);
    expect(result.receipts[0]?.id).toBe(`${tag}-limit-24`);
    expect(result.receipts.at(-1)?.id).toBe(`${tag}-limit-05`);
  });
  it("returns other for an unknown persisted trigger instead of rejecting the response", async () => {
    expect((await api().memoryReceipts.list({ path: "unknown.md" })).receipts[0]).toMatchObject({
      startedByPerson: false,
      originType: "other",
    });
  });
});
