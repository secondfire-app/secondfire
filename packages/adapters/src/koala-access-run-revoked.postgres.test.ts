import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, runAsTenant } from "@rakazo/db";
import {
  seedKoalaAgentGrant,
  seedKoalaCompanyMember,
} from "@rakazo/db/koala-access-fixtures-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ExecutorDeps } from "./runs/executor/executor-deps.js";
import { findContinuableRun } from "./runs/lifecycle/run-attempt.js";

const describePostgres =
  process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

// Invented data, restricted runtime role. A job runs as the person who started the work, so
// work whose person can no longer reach the agent is invisible to its own job.
describePostgres("Koala queued work of a person without access (PostgreSQL runtime role)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let system: PrismaClient;
  const organizations: string[] = [];
  const users: string[] = [];

  beforeAll(() => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = db.prisma;
    system = asSystem(prisma);
  });
  afterAll(async () => {
    if (!db) return;
    await system.organization.deleteMany({ where: { id: { in: organizations } } });
    await system.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
    await db.pool.end();
  });

  async function queued(status = "queued") {
    const spaceId = randomUUID();
    const ownerId = randomUUID();
    const memberId = randomUUID();
    organizations.push(spaceId);
    users.push(ownerId, memberId);
    for (const id of [ownerId, memberId])
      await system.user.create({
        data: { id, name: "Fixture", email: `${id}@example.test`, emailVerified: true },
      });
    await system.organization.create({
      data: { id: spaceId, name: "Fixture", slug: spaceId, createdAt: new Date() },
    });
    await system.space.create({ data: { id: spaceId, organizationId: spaceId, name: "Fixture" } });
    await seedKoalaCompanyMember(prisma, { spaceId, userId: ownerId, role: "owner" });
    await seedKoalaCompanyMember(prisma, { spaceId, userId: memberId, role: "member" });
    const bot = await system.bot.create({
      data: {
        spaceId,
        userId: ownerId,
        name: "Fixture",
        color: "ink",
        thread: { create: { spaceId, userId: ownerId } },
      },
      include: { thread: true },
    });
    await seedKoalaAgentGrant(prisma, { spaceId, botId: bot.id, userId: memberId });
    const scope = { spaceId, userId: memberId, botId: bot.id, threadId: bot.thread!.id };
    const task = await system.task.create({ data: { ...scope, prompt: "Fixture", status } });
    const run = await system.run.create({
      data: { ...scope, taskId: task.id, status, trigger: "user_message" },
    });
    const notify = vi.fn(async () => undefined);
    const publishSpaceChange = vi.fn(async () => undefined);
    const enqueue = vi.fn(async () => undefined);
    const deps = {
      prisma,
      events: { notify, publishSpaceChange },
      jobs: { enqueue, enqueueIn: vi.fn(), cancelIn: vi.fn(), cancel: vi.fn(), close: vi.fn() },
    } as unknown as ExecutorDeps;
    const ended = vi.fn();
    // As background-job-handlers runs every job: inside the context of the work's person.
    const find = () =>
      runAsTenant({ spaceId, userId: memberId }, () => findContinuableRun(deps, ended, run.id));
    const stored = () => system.run.findUniqueOrThrow({ where: { id: run.id } });
    const cancellations = () =>
      system.event.count({ where: { runId: run.id, type: "run.cancelled" } });
    return { spaceId, memberId, bot, run, task, find, stored, cancellations, notify };
  }

  it("continues the queued work of a person who still has access", async () => {
    const h = await queued();
    expect(await h.find()).toMatchObject({ id: h.run.id, status: "queued" });
    expect(await h.stored()).toMatchObject({ status: "queued", error: null, completedAt: null });
    expect(await h.cancellations()).toBe(0);
  });

  it.each([
    [
      "whose grant was removed",
      (h: Awaited<ReturnType<typeof queued>>) =>
        system.$executeRaw`DELETE FROM koala_access_grants WHERE "botId"=${h.bot.id}`,
    ],
    [
      "who left the company",
      (h: Awaited<ReturnType<typeof queued>>) =>
        system.spaceMember.delete({
          where: { spaceId_userId: { spaceId: h.spaceId, userId: h.memberId } },
        }),
    ],
  ])("cancels the queued work of a person %s, once, with a readable reason", async (_n, revoke) => {
    const h = await queued();
    await revoke(h);
    expect(await h.find()).toBeUndefined();
    const stored = await h.stored();
    expect(stored).toMatchObject({ status: "cancelled", leaseOwner: null });
    expect(stored.completedAt).toBeInstanceOf(Date);
    expect(stored.error).toMatch(/no longer has access/);
    expect(await system.task.findUniqueOrThrow({ where: { id: h.task.id } })).not.toMatchObject({
      status: "queued",
    });
    expect(await h.cancellations()).toBe(1);
    expect(h.notify).toHaveBeenCalledOnce();
    // The next scan finds finished work and does nothing more.
    expect(await h.find()).toBeUndefined();
    expect(await h.cancellations()).toBe(1);
  });

  it("leaves work that already ended alone", async () => {
    const h = await queued("completed");
    await system.$executeRaw`DELETE FROM koala_access_grants WHERE "botId"=${h.bot.id}`;
    expect(await h.find()).toBeUndefined();
    expect(await h.stored()).toMatchObject({ status: "completed", error: null });
    expect(await h.cancellations()).toBe(0);
  });
});
