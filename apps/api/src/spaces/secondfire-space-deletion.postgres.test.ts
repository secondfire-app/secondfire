import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type {
  AgentHomeStore,
  ArtifactStore,
  JobPublisher,
  SandboxProvider,
} from "@secondfire/adapter-kit";
import { runJobKey } from "@secondfire/adapter-kit";
import {
  asSystem,
  bootstrapUserSpace,
  createDb,
  createSpaceForMember,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { deleteSpaceWithContent } from "./space-deletion.js";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!process.env.VERIFY_DATABASE || !databaseUrl)("deleting a Space", () => {
  const db = createDb(databaseUrl!);
  const system = asSystem(db.prisma);
  const userId = `space-content-${randomUUID()}`;
  let root: string;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "secondfire-space-deletion-"));
    await system.user.create({
      data: { id: userId, name: "Owner", email: `${userId}@example.test`, emailVerified: true },
    });
  });

  afterAll(async () => {
    await system.organization.deleteMany({ where: { members: { some: { userId } } } });
    await system.user.deleteMany({ where: { id: userId } });
    await rm(root, { recursive: true, force: true });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  // Our row rules hide a claimed Space from its owner, so its teardown once found nothing to do.
  it("stops its bots' work and removes its stored files", async () => {
    const home = await bootstrapUserSpace(system, { id: userId });
    const { id: spaceId } = await createSpaceForMember(system, {
      currentSpaceId: home.spaceId,
      userId,
      name: "Work",
    });
    const owned = { spaceId, userId };
    const bot = await system.bot.create({ data: { ...owned, name: "Helper", color: "blue" } });
    const work = { ...owned, botId: bot.id };
    const thread = await system.thread.create({ data: work });
    const task = await system.task.create({
      data: { ...work, threadId: thread.id, prompt: "Go", status: "queued" },
    });
    const run = await system.run.create({
      data: { ...work, threadId: thread.id, taskId: task.id, status: "queued", trigger: "user" },
    });
    const storageKey = `artifacts/${spaceId}/${randomUUID()}`;
    await system.artifact.create({
      data: { ...work, storageKey, name: "plan.txt", mimeType: "text/plain", size: 4, hash: "h" },
    });
    const removed = vi.fn(async () => undefined);
    const cancelled = vi.fn(async () => undefined);

    await runAsTenant(owned, () =>
      deleteSpaceWithContent(
        {
          prisma: db.prisma,
          sandbox: { destroy: vi.fn() } as unknown as SandboxProvider,
          home: { remove: vi.fn() } as unknown as AgentHomeStore,
          jobs: { cancel: cancelled, enqueue: vi.fn() } as unknown as JobPublisher,
          memoryProviders: { resolve: async () => null },
          artifacts: { remove: removed } as unknown as ArtifactStore,
          dataDir: root,
        },
        { spaceId: home.spaceId, userId },
        spaceId,
      ),
    );

    expect(await system.space.findUnique({ where: { id: spaceId } })).toBeNull();
    expect(removed).toHaveBeenCalledWith(storageKey, expect.anything());
    expect(cancelled).toHaveBeenCalledWith(runJobKey(run.id));
  });
});
