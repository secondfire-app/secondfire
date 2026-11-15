import { randomBytes } from "node:crypto";
import {
  acknowledgeAwaySummary,
  createDb,
  createThreadMessage,
  LocalKeyProvider,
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
      await db.prisma.user.deleteMany({ where: { id: actor.userId } });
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
      await acknowledgeAwaySummary(db.prisma, actor, now);
      const after = await getAwaySummary(db.prisma, actor, now);
      expect(after.rows).toHaveLength(1);
      expect(after.rows[0]).toMatchObject({
        group: "waiting",
        preview: "Posso mandarlo? [redacted]",
      });
    });
  });
});
