import { randomBytes } from "node:crypto";
import {
  acknowledgeAwaySummary,
  createDb,
  createThreadMessage,
  LocalKeyProvider,
  Prisma,
  readAwaySummaryCandidates,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAwaySummary } from "./away-summary.js";

const suite = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
suite("away summary with stored encrypted messages", () => {
  const prefix = `away-${process.pid}-${Date.now()}`;
  const actor = { userId: `${prefix}-alice`, spaceId: prefix };
  const now = new Date("2026-11-15T12:00:00Z");
  let db: ReturnType<typeof createDb>;
  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!, {
      keyProvider: new LocalKeyProvider([{ id: prefix, key: randomBytes(32) }]),
      encryptContent: true,
    });
    await runAsSystem("invented away summary fixture", async () => {
      await db.prisma.user.create({
        data: { id: actor.userId, name: "Alice", email: `${prefix}@example.test` },
      });
      await db.prisma.organization.create({
        data: { id: prefix, name: "Inventato", slug: prefix, createdAt: now },
      });
      await db.prisma.space.create({
        data: { id: prefix, organizationId: prefix, name: "Inventato" },
      });
      await db.prisma.member.create({
        data: {
          id: prefix,
          organizationId: prefix,
          userId: actor.userId,
          role: "owner",
          createdAt: now,
        },
      });
      await db.prisma.spaceMember.upsert({
        where: { spaceId_userId: actor },
        create: { id: prefix, organizationId: prefix, ...actor, role: "owner", createdAt: now },
        update: { role: "owner" },
      });
      await db.prisma.bot.create({
        data: {
          id: prefix,
          spaceId: prefix,
          userId: actor.userId,
          name: "Legale",
          color: "#2A92FE",
          koalaAppearance: { ears: "punta", nose: "rombo" },
        },
      });
      await db.prisma.thread.create({
        data: { id: prefix, spaceId: prefix, userId: actor.userId, botId: prefix },
      });
      for (const [id, status, userId] of [
        ["done", "completed", actor.userId],
        ["ask", "waiting_input", actor.userId],
        ["peer", "completed", "another-person"],
      ]) {
        const task = await db.prisma.task.create({
          data: {
            spaceId: prefix,
            userId: userId!,
            botId: prefix,
            threadId: prefix,
            prompt: "Controllo inventato",
            status: "running",
          },
        });
        await db.prisma.run.create({
          data: {
            id: `${prefix}-${id}`,
            spaceId: prefix,
            userId: userId!,
            botId: prefix,
            threadId: prefix,
            taskId: task.id,
            trigger: "routine",
            status: status!,
            completedAt: status === "completed" ? new Date("2026-11-15T11:00:00Z") : null,
            updatedAt: new Date("2026-11-15T11:00:00Z"),
          },
        });
        await createThreadMessage(db.prisma, {
          threadId: prefix,
          runId: `${prefix}-${id}`,
          botId: prefix,
          role: "bot",
          blocks:
            id === "ask"
              ? [{ kind: "ask", text: "Posso mandarlo? [redacted]", status: "pending" }]
              : [
                  {
                    kind: "text",
                    text: id === "peer" ? "Non mostrare" : "Controllato. [redacted]",
                  },
                ],
        });
      }
    });
  });
  afterAll(async () => {
    if (!db) return;
    await runAsSystem("remove invented away summary fixture", async () => {
      await db.prisma.organization.deleteMany({ where: { id: prefix } });
      await db.prisma.user.deleteMany({ where: { id: { in: [actor.userId, `${prefix}-bruno`] } } });
    });
    await db.prisma.$disconnect();
    await db.pool.end();
  });
  it("decrypts only display blocks, retains redactions, isolates ownership and keeps pending asks after acknowledgment", async () => {
    const raw = await db.pool.query(
      'SELECT blocks::text AS blocks FROM messages WHERE "threadId"=$1',
      [prefix],
    );
    expect(JSON.stringify(raw.rows)).not.toContain("Controllato");
    await runAsTenant(actor, async () => {
      const summary = await getAwaySummary(db.prisma, actor, now);
      expect(summary.rows.map((row) => row.preview).sort()).toEqual([
        "Controllato. [redacted]",
        "Posso mandarlo? [redacted]",
      ]);
      expect(summary.rows.every((row) => row.messageId)).toBe(true);
      await acknowledgeAwaySummary(db.prisma, actor, now, now);
      const after = await getAwaySummary(db.prisma, actor, now);
      expect(after.rows).toHaveLength(1);
      expect(after.rows[0]).toMatchObject({
        group: "waiting",
        preview: "Posso mandarlo? [redacted]",
      });
    });
  });
  it("excludes an encrypted channel delivery from an identity in another space of the same person", async () => {
    const otherSpace = `${prefix}-identity-space`;
    await runAsSystem("invented channel identities", async () => {
      await db.prisma.space.create({
        data: { id: otherSpace, organizationId: prefix, name: "Altra stanza inventata" },
      });
      for (const [address, userId, spaceId] of [
        ["own-address", actor.userId, otherSpace],
        ["peer-address", "another-person", prefix],
      ]) {
        const bot = await db.prisma.bot.create({
          data: { spaceId: spaceId!, userId: userId!, name: "Inventato", color: "#2A92FE" },
        });
        await db.prisma.messagingIdentity.create({
          data: {
            provider: prefix,
            address: address!,
            userId: userId!,
            spaceId: spaceId!,
            botId: bot.id,
          },
        });
        const source = await createThreadMessage(db.prisma, {
          threadId: prefix,
          role: "user",
          blocks: [
            {
              kind: "channel_message",
              provider: prefix,
              channelId: "invented",
              fromAddress: address!,
              fromLabel: "Inventato",
              text: "Corpo cifrato",
            },
          ],
        });
        const task = await db.prisma.task.create({
          data: {
            spaceId: prefix,
            userId: actor.userId,
            botId: prefix,
            threadId: prefix,
            prompt: "Inventato",
            status: "completed",
          },
        });
        const run = await db.prisma.run.create({
          data: {
            id: `${prefix}-${address}`,
            spaceId: prefix,
            userId: actor.userId,
            botId: prefix,
            threadId: prefix,
            taskId: task.id,
            sourceMessageId: source.id,
            status: "completed",
            trigger: "messaging",
            completedAt: new Date("2026-11-15T12:04:00Z"),
          },
        });
        await createThreadMessage(db.prisma, {
          threadId: prefix,
          runId: run.id,
          botId: prefix,
          role: "bot",
          blocks: [{ kind: "text", text: "Risposta inventata" }],
        });
      }
    });
    await runAsTenant(actor, async () => {
      const summary = await getAwaySummary(db.prisma, actor, new Date("2026-11-15T12:05:00Z"));
      expect(summary.rows.map((row) => row.runId)).not.toContain(`${prefix}-own-address`);
      expect(summary.rows.map((row) => row.runId)).toContain(`${prefix}-peer-address`);
    });
  });
  it("uses the real bounded query and outcome index on the migrated schema", async () => {
    const role = await db.pool.query(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user",
    );
    expect(role.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
    const inserted = await runAsSystem("seed indexed away summary history", () =>
      db.prisma.$executeRaw(Prisma.sql`
      INSERT INTO runs (id, "spaceId", "userId", "botId", "threadId", "taskId", status, trigger, "completedAt", "updatedAt")
      SELECT ${prefix}||'-old-'||n, "spaceId", "userId", "botId", "threadId", "taskId", 'completed', 'routine', '2025-01-01', '2025-01-01'
      FROM runs CROSS JOIN generate_series(1,20000) n WHERE id=${`${prefix}-done`}`),
    );
    expect(inserted).toBe(20_000);
    await db.pool.query(
      "ANALYZE runs; ANALYZE messages; ANALYZE threads; ANALYZE bots; ANALYZE chat_groups",
    );
    await runAsTenant(actor, async () => {
      let sql: Prisma.Sql | undefined;
      await readAwaySummaryCandidates(
        {
          $queryRaw: (query: Prisma.Sql) => {
            sql = query;
            return db.prisma.$queryRaw(query);
          },
        } as typeof db.prisma,
        actor,
        { since: new Date("2026-11-14T12:00:00Z"), acknowledged: true },
        now,
      );
      expect(sql?.text).toContain("UNION ALL");
      const explained = await db.prisma.$queryRaw<
        Array<{ "QUERY PLAN": Array<{ Plan: Record<string, unknown> }> }>
      >(Prisma.sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql!}`);
      const nodes: Record<string, unknown>[] = [];
      const visit = (node: Record<string, unknown>) => {
        nodes.push(node);
        for (const child of (node.Plans ?? []) as Record<string, unknown>[]) visit(child);
      };
      visit(explained[0]!["QUERY PLAN"][0]!.Plan);
      const scans = nodes.filter((node) => node["Relation Name"] === "runs");
      expect(scans.length).toBeGreaterThan(0);
      expect(nodes.some((node) => String(node["Index Name"]).startsWith("koala_away_"))).toBe(true);
      for (const node of scans) {
        expect(node["Node Type"]).toMatch(/^(?:Index(?: Only)? Scan|Bitmap Heap Scan)$/);
        expect(
          (Number(node["Actual Rows"]) +
            Number(node["Rows Removed by Filter"] ?? 0) +
            Number(node["Rows Removed by Index Recheck"] ?? 0)) *
            Number(node["Actual Loops"]),
        ).toBeLessThan(1000);
      }
    });
  });
  // Koala: what waits for the person's answer is listed whoever started it, under the app's
  // restricted role; a colleague's question in his private chat never is, not even to the owner.
  it("lists the person's own pending question whoever started it, never a colleague's private one", async () => {
    const colleague = `${prefix}-bruno`;
    const privateChat = `${prefix}-bruno-chat`;
    await runAsSystem("invented pending questions", async () => {
      await db.prisma.user.create({
        data: { id: colleague, name: "Bruno", email: `${prefix}-bruno@example.test` },
      });
      await db.prisma.member.create({
        data: {
          id: colleague,
          organizationId: prefix,
          userId: colleague,
          role: "member",
          createdAt: now,
        },
      });
      await db.prisma.spaceMember.create({
        data: {
          id: colleague,
          organizationId: prefix,
          spaceId: prefix,
          userId: colleague,
          role: "member",
          createdAt: now,
        },
      });
      await db.prisma.thread.create({
        data: {
          id: privateChat,
          spaceId: prefix,
          userId: colleague,
          botId: prefix,
          isPrimary: false,
        },
      });
      for (const [id, userId, threadId] of [
        ["own-question", actor.userId, prefix],
        ["peer-question", colleague, privateChat],
      ] as const) {
        const task = await db.prisma.task.create({
          data: {
            spaceId: prefix,
            userId,
            botId: prefix,
            threadId,
            prompt: "Domanda inventata",
            status: "running",
          },
        });
        await db.prisma.run.create({
          data: {
            id: `${prefix}-${id}`,
            spaceId: prefix,
            userId,
            botId: prefix,
            threadId,
            taskId: task.id,
            trigger: "user",
            status: "waiting_input",
            updatedAt: new Date("2026-11-15T11:30:00Z"),
          },
        });
        await createThreadMessage(db.prisma, {
          threadId,
          runId: `${prefix}-${id}`,
          botId: prefix,
          role: "bot",
          blocks: [
            {
              kind: "ask",
              text: id === "own-question" ? "Posso procedere?" : "Non mostrare",
              status: "pending",
            },
          ],
        });
      }
    });
    await runAsTenant(actor, async () => {
      const summary = await getAwaySummary(db.prisma, actor, now);
      const ids = summary.rows.map((row) => row.runId);
      expect(ids).toContain(`${prefix}-own-question`);
      expect(ids).not.toContain(`${prefix}-peer-question`);
      expect(summary.rows.find((row) => row.runId === `${prefix}-own-question`)).toMatchObject({
        group: "waiting",
        preview: "Posso procedere?",
        task: { kind: "request", text: "Domanda inventata" },
      });
    });
  });
});
