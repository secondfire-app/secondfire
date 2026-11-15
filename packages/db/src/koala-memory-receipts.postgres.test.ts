import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./client.js";
import { recordMemoryReceipts } from "./koala-memory-receipts.js";
import { runAsSystem, runAsTenant } from "./row-security.js";

const enabled =
  process.env.VERIFY_DATABASE === "1" &&
  process.env.DATABASE_MIGRATION_URL &&
  process.env.DATABASE_URL;
(enabled ? describe : describe.skip)("Koala memory receipts PostgreSQL", () => {
  const tag = `receipt-${process.pid}-${Date.now()}`;
  let admin: ReturnType<typeof createDb>;
  let app: ReturnType<typeof createDb>;
  const migration = () =>
    readFileSync(
      new URL(
        "../prisma/migrations/29990107000000_koala_memory_receipts/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
  const system = <T>(fn: () => Promise<T>) => runAsSystem("invented memory receipt fixture", fn);
  const tenant = (spaceId: string) => ({ spaceId, userId: tag });
  const row = (id: string, spaceId = tag) => ({
    id,
    spaceId,
    path: "notes/fact.md",
    botId: tag,
    botName: "Invented Agent",
    userId: tag,
    userName: "Invented Person",
    sourceAuthorUserId: tag,
    sourceAuthorName: "Invented Sender",
    runId: "past-run",
    sourceMessageId: "past-message",
    sourceThreadId: "past-chat",
    toolName: "write",
    originType: "user",
  });
  beforeAll(async () => {
    admin = createDb(process.env.DATABASE_MIGRATION_URL!);
    app = createDb(process.env.DATABASE_URL!);
    const client = await admin.pool.connect();
    try {
      await client.query(migration());
      await client.query(migration());
    } finally {
      client.release();
    }
    await system(async () => {
      const p = app.prisma;
      await p.organization.create({
        data: { id: tag, name: "Invented", slug: tag, createdAt: new Date() },
      });
      await p.user.create({
        data: {
          id: tag,
          name: "Invented Person",
          email: `${tag}@example.test`,
          emailVerified: true,
        },
      });
      for (const id of [tag, `${tag}-other`])
        await p.space.create({ data: { id, organizationId: tag, name: "Invented" } });
      await p.bot.create({
        data: { id: tag, spaceId: tag, userId: tag, name: "Invented Agent", color: "#000000" },
      });
      await p.memoryReceipt.createMany({
        data: [row(`${tag}-one`), row(`${tag}-two`, `${tag}-other`)],
      });
    });
  });
  afterAll(async () => {
    if (app) {
      await system(async () => {
        await app.prisma.organization.deleteMany({ where: { id: tag } });
        await app.prisma.user.deleteMany({ where: { id: tag } });
      });
      await app.prisma.$disconnect();
      await app.pool.end();
    }
    if (admin) {
      await admin.prisma.$disconnect();
      await admin.pool.end();
    }
  });
  it("uses a restricted runtime login and isolates reads and writes by space", async () => {
    const roles = await app.pool.query(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user",
    );
    expect(roles.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    const result = await runAsTenant(tenant(tag), () => app.prisma.memoryReceipt.findMany());
    expect(result.map((r) => r.id)).toEqual([`${tag}-one`]);
    await expect(
      runAsTenant(tenant(tag), () =>
        app.prisma.memoryReceipt.create({ data: row(`${tag}-forged`, `${tag}-other`) }),
      ),
    ).rejects.toThrow();
    const connection = await app.pool.connect();
    try {
      expect((await connection.query("SELECT * FROM koala_memory_receipts")).rows).toEqual([]);
    } finally {
      connection.release();
    }
  });
  it("persists service-resolved provenance through the real Prisma client", async () => {
    await system(async () => {
      const p = app.prisma;
      await p.thread.create({ data: { id: tag, spaceId: tag, userId: tag, botId: tag } });
      await p.message.create({
        data: { id: tag, threadId: tag, role: "user", authorUserId: tag, seq: 1, blocks: [] },
      });
      await p.task.create({
        data: {
          id: tag,
          spaceId: tag,
          userId: tag,
          botId: tag,
          threadId: tag,
          prompt: "Invented",
          status: "running",
        },
      });
      await p.run.create({
        data: {
          id: tag,
          spaceId: tag,
          userId: tag,
          botId: tag,
          threadId: tag,
          taskId: tag,
          status: "running",
          trigger: "user",
          sourceMessageId: tag,
        },
      });
    });
    await runAsTenant(tenant(tag), () =>
      recordMemoryReceipts(app.prisma, { ...tenant(tag), runId: tag, botId: tag }, "edit", {
        path: "notes/fact.md",
      }),
    );
    const rows = await runAsTenant(tenant(tag), () =>
      app.prisma.memoryReceipt.findMany({ where: { runId: tag } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      botId: tag,
      botName: "Invented Agent",
      userId: tag,
      userName: "Invented Person",
      sourceMessageId: tag,
      sourceThreadId: tag,
      path: "notes/fact.md",
      toolName: "edit",
      originType: "user",
      createdAt: expect.any(Date),
    });
  });
  it("preserves snapshots after agent and person deletion, but cascades space deletion", async () => {
    await system(async () => {
      await app.prisma.bot.delete({ where: { id: tag } });
      await app.prisma.user.delete({ where: { id: tag } });
    });
    const receipt = await runAsTenant(tenant(tag), () =>
      app.prisma.memoryReceipt.findUnique({ where: { id: `${tag}-one` } }),
    );
    expect(receipt).toMatchObject({
      botId: tag,
      botName: "Invented Agent",
      userId: tag,
      userName: "Invented Person",
      sourceAuthorName: "Invented Sender",
    });
    await system(() => app.prisma.space.delete({ where: { id: tag } }));
    expect(await system(() => app.prisma.memoryReceipt.count({ where: { spaceId: tag } }))).toBe(0);
  });
});
