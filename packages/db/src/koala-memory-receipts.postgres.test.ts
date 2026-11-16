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
      const cleanup = readFileSync(
        new URL(
          "../prisma/migrations/29990107020000_koala_memory_receipt_drop_sheet_index/migration.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await client.query(cleanup);
      await client.query(cleanup);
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
      await p.member.create({
        data: { id: tag, organizationId: tag, userId: tag, role: "owner", createdAt: new Date() },
      });
      await p.spaceMember.upsert({
        where: { spaceId_userId: tenant(tag) },
        create: {
          id: tag,
          organizationId: tag,
          ...tenant(tag),
          role: "owner",
          createdAt: new Date(),
        },
        update: { role: "owner" },
      });
      await p.bot.create({
        data: { id: tag, spaceId: tag, userId: tag, name: "Invented Agent", color: "#000000" },
      });
      await p.memoryReceipt.createMany({
        data: [row(`${tag}-one`), row(`${tag}-two`, `${tag}-other`)],
      });
    });
  });
  it("persists successful writes for a limited requester who cannot view memory", async () => {
    const userId = `${tag}-limited`;
    const path = "notes/limited-request.md";
    await system(async () => {
      await app.prisma.user.create({
        data: { id: userId, name: "Invented Limited", email: `${userId}@example.test` },
      });
      await app.prisma.member.create({
        data: { id: userId, organizationId: tag, userId, role: "member", createdAt: new Date() },
      });
      await app.prisma.spaceMember.upsert({
        where: { spaceId_userId: { spaceId: tag, userId } },
        create: {
          id: userId,
          organizationId: tag,
          spaceId: tag,
          userId,
          role: "member",
          createdAt: new Date(),
        },
        update: { role: "member" },
      });
      const limits = {
        mode: "act",
        email: false,
        files: true,
        computer: false,
        instructions: false,
        memory: false,
        activity: false,
      };
      await app.prisma
        .$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries") VALUES (${userId},${tag},${tag},'user',${userId},'limited',${JSON.stringify(limits)}::jsonb)`;
    });
    try {
      await runAsTenant({ spaceId: tag, userId }, () =>
        recordMemoryReceipts(app.prisma, { spaceId: tag, userId, botId: tag }, "write", {
          document: path,
        }),
      );
      expect(
        await system(() => app.prisma.memoryReceipt.findMany({ where: { spaceId: tag, path } })),
      ).toEqual([expect.objectContaining({ userId, botId: tag, toolName: "write", path })]);
      expect(
        await runAsTenant({ spaceId: tag, userId }, () =>
          app.prisma.memoryReceipt.findMany({ where: { spaceId: tag, path } }),
        ),
      ).toEqual([]);
    } finally {
      await system(() => app.prisma.memoryReceipt.deleteMany({ where: { spaceId: tag, path } }));
      await system(() => app.prisma.user.deleteMany({ where: { id: userId } }));
    }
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
  it("keeps only the case-insensitive sheet lookup index", async () => {
    const indexes = await admin.pool.query(
      "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='koala_memory_receipts'",
    );
    expect(indexes.rows.some((row) => row.indexname === "koala_memory_receipts_sheet_idx")).toBe(
      false,
    );
    expect(
      indexes.rows.find((row) => row.indexname === "koala_memory_receipts_lookup_idx")?.indexdef,
    ).toContain("lower(path)");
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
        document: "notes/fact",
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
      startedByPerson: true,
      toolName: "edit",
      originType: "user",
      createdAt: expect.any(Date),
    });
  });
  it("keeps the scheduled owner separate from the initiator and snapshots the routine name", async () => {
    await system(async () => {
      await app.prisma.routine.create({
        data: {
          id: tag,
          spaceId: tag,
          userId: tag,
          botId: tag,
          threadId: tag,
          name: "Invented schedule",
          prompt: "Invented",
          crons: [],
        },
      });
      await app.prisma.run.update({
        where: { id: tag },
        data: { trigger: "routine", routineId: tag },
      });
      await app.prisma.bot.create({
        data: {
          id: `${tag}-helper`,
          spaceId: tag,
          userId: tag,
          name: "Invented Helper",
          color: "#000000",
        },
      });
    });
    await runAsTenant(tenant(tag), () =>
      recordMemoryReceipts(
        app.prisma,
        { ...tenant(tag), runId: tag, botId: `${tag}-helper` },
        "write",
        { documents: [{ path: "/Notes/Auto" }, { path: "./notes//auto.md" }] },
      ),
    );
    await system(() =>
      app.prisma.routine.update({ where: { id: tag }, data: { name: "Renamed later" } }),
    );
    const rows = await runAsTenant(tenant(tag), () =>
      app.prisma.memoryReceipt.findMany({ where: { path: "notes/auto.md" } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      botId: `${tag}-helper`,
      botName: "Invented Helper",
      userId: tag,
      userName: "Invented Person",
      startedByPerson: false,
      originType: "routine",
      routineName: "Invented schedule",
    });
  });
  it("upgrades old nullable receipts and replays without rewriting existing attribution", async () => {
    const schema = `receipt_upgrade_${process.pid}`;
    const client = await admin.pool.connect();
    const upgrade = readFileSync(
      new URL(
        "../prisma/migrations/29990107010000_koala_memory_receipt_attribution/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    try {
      await client.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}";
        CREATE TABLE spaces(id text PRIMARY KEY); CREATE TABLE messages(id text PRIMARY KEY, role text);
        CREATE FUNCTION app_rls_bypass() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;`);
      await client.query(migration());
      await client.query(`INSERT INTO spaces VALUES ('space'); INSERT INTO messages VALUES ('person-message','user');
        INSERT INTO koala_memory_receipts(id,"spaceId",path,"botId","userName","originType","toolName","sourceMessageId") VALUES
          ('pathless','space',NULL,'bot','Owner','routine','exec',NULL),
          ('human','space','human.md',NULL,'Person','user','write',NULL),
          ('routine','space','routine.md','bot','Owner','routine','write',NULL),
          ('follow','space','follow.md','bot','Person','follow_up','write','person-message'),
          ('unknown','space','unknown.md','bot','Owner','future-trigger','write',NULL);`);
      await client.query(upgrade);
      await client.query(
        `UPDATE koala_memory_receipts SET "routineName"='Saved snapshot' WHERE id='routine'`,
      );
      await client.query(upgrade);
      const rows = (
        await client.query(
          `SELECT id,"startedByPerson","routineName" FROM koala_memory_receipts ORDER BY id`,
        )
      ).rows;
      expect(rows).toEqual([
        { id: "follow", startedByPerson: true, routineName: null },
        { id: "human", startedByPerson: true, routineName: null },
        { id: "routine", startedByPerson: false, routineName: "Saved snapshot" },
        { id: "unknown", startedByPerson: false, routineName: null },
      ]);
      await expect(
        client.query(
          `INSERT INTO koala_memory_receipts(id,"spaceId",path,"toolName") VALUES ('bad','space',NULL,'write')`,
        ),
      ).rejects.toMatchObject({ code: "23502" });
    } finally {
      await client.query(
        `ROLLBACK; SET search_path TO public; DROP SCHEMA IF EXISTS "${schema}" CASCADE`,
      );
      client.release();
    }
  });
  it("preserves snapshots after agent and person deletion, but cascades space deletion", async () => {
    await system(async () => {
      await app.prisma.bot.delete({ where: { id: tag } });
      await app.prisma.user.delete({ where: { id: tag } });
    });
    expect(
      await runAsTenant(tenant(tag), () =>
        app.prisma.memoryReceipt.findUnique({ where: { id: `${tag}-one` } }),
      ),
    ).toBeNull();
    const receipt = await system(() =>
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
