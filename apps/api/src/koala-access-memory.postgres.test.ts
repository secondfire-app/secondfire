import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { asSystem, createDb, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala memory facets on filesystem sheets and receipts", () => {
  const tag = randomUUID();
  const owner = `${tag}-T`,
    member = `${tag}-R`,
    botId = `${tag}-legal`,
    hidden = `${tag}-hidden`;
  let db: ReturnType<typeof createDb>, root: string;
  const actor = (userId = member) => ({
    spaceId: tag,
    userId,
    email: `${userId}@example.test`,
    isDeploymentOwner: false,
  });
  const api = (userId = member) =>
    createRouterClient(
      createRouter({
        prisma: db.prisma,
        env: { memorySheets: { directory: root, spaceId: tag } },
      } as unknown as RouterDeps),
      { context: { actor: actor(userId), sessionId: `${userId}-session` } },
    );
  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    root = await mkdtemp(join(tmpdir(), "koala-access-memory-"));
    for (const folder of ["Legal", "Hidden", "Company"]) await mkdir(join(root, folder));
    await writeFile(join(root, "Legal", "fact.md"), "# Invented legal memory\n\nPrivate detail");
    await writeFile(join(root, "Hidden", "fact.md"), "# Invented hidden memory");
    await writeFile(
      join(root, "Company", "index.md"),
      "# Shared index\n\n[[Legal/fact.md]] [[Hidden/fact.md]]",
    );
    const p = asSystem(db.prisma);
    await p.organization.create({
      data: { id: tag, name: "Invented", slug: tag, createdAt: new Date() },
    });
    await p.space.create({ data: { id: tag, organizationId: tag, name: "Invented" } });
    for (const userId of [owner, member]) {
      await p.user.create({ data: { id: userId, name: userId, email: `${userId}@example.test` } });
      await p.member.create({
        data: { id: userId, organizationId: tag, userId, role: "member", createdAt: new Date() },
      });
      await p.spaceMember.upsert({
        where: { spaceId_userId: { spaceId: tag, userId } },
        create: {
          id: `${userId}-space`,
          spaceId: tag,
          organizationId: tag,
          userId,
          role: userId === owner ? "owner" : "member",
          createdAt: new Date(),
        },
        update: { role: userId === owner ? "owner" : "member" },
      });
    }
    for (const [id, name] of [
      [botId, "Legal"],
      [hidden, "Hidden"],
    ] as const)
      await p.bot.create({ data: { id, name, spaceId: tag, userId: owner, color: "blue" } });
    const boundaries = JSON.stringify({
      mode: "respond",
      email: false,
      files: false,
      computer: false,
      instructions: false,
      memory: false,
      activity: true,
    });
    await p.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries") VALUES (${tag},${tag},${botId},'user',${member},'limited',${boundaries}::jsonb)`;
    for (const id of [botId, hidden])
      await p.$executeRaw`INSERT INTO koala_memory_receipts (id,"spaceId",path,"botId","botName","toolName") VALUES (${id},${tag},'Company/index.md',${id},'Invented agent','read')`;
  });
  afterAll(async () => {
    if (db) {
      const p = asSystem(db.prisma);
      await p.organization.delete({ where: { id: tag } });
      await p.user.deleteMany({ where: { id: { in: [owner, member] } } });
      await db.prisma.$disconnect();
      await db.pool.end();
    }
    if (root) await rm(root, { recursive: true, force: true });
  });
  it("filters agent sheets and map links without hiding company sheets", async () => {
    const result = await api().memorySheets.list({});
    expect(result.sheets.map((sheet) => sheet.path)).toEqual(["Company/index.md"]);
    expect(result.sheets[0]?.links).toEqual([]);
    const index = await api().memorySheets.read({ path: "Company/index.md" });
    expect(index.links).toEqual([]);
    expect((await api(owner).memorySheets.list({})).sheets).toHaveLength(3);
  });
  it.each(["Legal/fact.md", "Hidden/fact.md"])(
    "refuses direct reads, writes and receipts for %s",
    async (path) => {
      await expect(api().memorySheets.read({ path })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        api().memorySheets.write({ path, content: "Changed", expectedRevision: null }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(api().memoryReceipts.list({ path })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    },
  );
  it("does not reveal denied agent receipts attached to a shared sheet", async () => {
    expect((await api().memoryReceipts.list({ path: "Company/index.md" })).receipts).toEqual([]);
    expect(
      (await api(owner).memoryReceipts.list({ path: "Company/index.md" })).receipts,
    ).toHaveLength(2);
  });
  it("applies a memory grant and its revocation on the next request", async () => {
    const p = asSystem(db.prisma);
    await p.$executeRaw`UPDATE koala_access_grants SET "ownBoundaries"=jsonb_set("ownBoundaries",'{memory}','true') WHERE id=${tag}`;
    expect((await api().memorySheets.list({})).sheets.map((sheet) => sheet.path)).toContain(
      "Legal/fact.md",
    );
    expect((await api().memorySheets.read({ path: "Legal/fact.md" })).content).toContain(
      "Private detail",
    );
    expect((await api().memoryReceipts.list({ path: "Company/index.md" })).receipts).toHaveLength(
      1,
    );
    await p.$executeRaw`UPDATE koala_access_grants SET "ownBoundaries"=jsonb_set("ownBoundaries",'{memory}','false') WHERE id=${tag}`;
    await expect(api().memorySheets.read({ path: "Legal/fact.md" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
  it("does not reopen an agent's existing memory folder after the agent is renamed", async () => {
    const p = asSystem(db.prisma);
    await p.bot.update({ where: { id: botId }, data: { name: "Renamed legal agent" } });
    try {
      await expect(api().memorySheets.read({ path: "Legal/fact.md" })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      expect((await api().memorySheets.list({})).sheets.map((sheet) => sheet.path)).not.toContain(
        "Legal/fact.md",
      );
    } finally {
      await p.bot.update({ where: { id: botId }, data: { name: "Legal" } });
    }
  });
  it("keeps archived agents under their existing memory grants", async () => {
    const p = asSystem(db.prisma);
    await p.bot.update({ where: { id: botId }, data: { archivedAt: new Date() } });
    try {
      await expect(api().memorySheets.read({ path: "Legal/fact.md" })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await p.$executeRaw`UPDATE koala_access_grants SET "ownBoundaries"=jsonb_set("ownBoundaries",'{memory}','true') WHERE id=${tag}`;
      expect((await api().memorySheets.read({ path: "Legal/fact.md" })).content).toContain(
        "Private detail",
      );
    } finally {
      await p.bot.update({ where: { id: botId }, data: { archivedAt: null } });
      await p.$executeRaw`UPDATE koala_access_grants SET "ownBoundaries"=jsonb_set("ownBoundaries",'{memory}','false') WHERE id=${tag}`;
    }
  });
  it("keeps deleted-agent folders closed in reads, writes, searches, map links and receipts", async () => {
    const p = asSystem(db.prisma);
    const deleted = `${tag}-deleted`;
    await mkdir(join(root, "Deleted"));
    await writeFile(join(root, "Deleted", "fact.md"), "# Deleted private memory");
    await p.bot.create({
      data: { id: deleted, name: "Deleted", spaceId: tag, userId: owner, color: "blue" },
    });
    await p.$executeRaw`INSERT INTO koala_memory_receipts (id,"spaceId",path,"botId","botName","toolName") VALUES (${deleted},${tag},'Deleted/fact.md',${deleted},'Deleted','write')`;
    await p.bot.delete({ where: { id: deleted } });
    await expect(api().memorySheets.read({ path: "Deleted/fact.md" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      api().memorySheets.write({
        path: "Deleted/new.md",
        content: "Changed",
        expectedRevision: null,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(api().memoryReceipts.list({ path: "Deleted/fact.md" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect((await api().memorySheets.list({ query: "Deleted" })).sheets).toEqual([]);
    expect((await api(owner).memorySheets.read({ path: "Deleted/fact.md" })).content).toContain(
      "Deleted private memory",
    );
    expect(
      (await api(owner).memoryReceipts.list({ path: "Deleted/fact.md" })).receipts.map(
        (row) => row.id,
      ),
    ).toEqual([deleted]);
    const rows = await runAsTenant(
      { spaceId: tag, userId: member },
      () =>
        db.prisma.$queryRaw<
          Array<{ folder: string }>
        >`SELECT folder FROM koala_access_memory_folders WHERE "spaceId"=${tag}`,
    );
    expect(rows.map((row) => row.folder)).not.toContain("deleted");
    expect(rows.map((row) => row.folder)).not.toContain("legal");
  });
  it("requires memory permission for every agent sharing a current or historical folder name", async () => {
    const p = asSystem(db.prisma);
    const duplicate = `${tag}-duplicate`;
    await p.bot.create({
      data: { id: duplicate, name: "LEGAL", spaceId: tag, userId: owner, color: "blue" },
    });
    await p.$executeRaw`UPDATE koala_access_grants SET "ownBoundaries"=jsonb_set("ownBoundaries",'{memory}','true') WHERE id=${tag}`;
    try {
      await expect(api().memorySheets.read({ path: "Legal/fact.md" })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await p.bot.update({ where: { id: duplicate }, data: { name: "Different name" } });
      await expect(api().memorySheets.read({ path: "Legal/fact.md" })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await p.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level) VALUES (${duplicate},${tag},${duplicate},'user',${member},'full')`;
      expect((await api().memorySheets.read({ path: "Legal/fact.md" })).content).toContain(
        "Private detail",
      );
    } finally {
      await p.$executeRaw`UPDATE koala_access_grants SET "ownBoundaries"=jsonb_set("ownBoundaries",'{memory}','false') WHERE id=${tag}`;
    }
  });
});
