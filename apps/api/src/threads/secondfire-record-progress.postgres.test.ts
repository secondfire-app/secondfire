import { randomUUID } from "node:crypto";
import type { Actor } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import {
  activeRecordProgress,
  asSystem,
  createDb,
  provisionMessagingIdentity,
  recordBatch,
  recordProgressScope,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listSpaceRuns } from "./runs.js";

const url = process.env.DATABASE_URL;
describe.skipIf(!url || process.env.VERIFY_DATABASE !== "1")(
  "record counts during a job (PostgreSQL)",
  () => {
    let db: ReturnType<typeof createDb>;
    let system: PrismaClient;
    let identity: Awaited<ReturnType<typeof provisionMessagingIdentity>>;
    let owner: Actor;
    let run: Pick<Actor, "userId" | "spaceId"> & { id: string };
    let elapsed: number;
    const signal = vi.fn(async (_scope: string, _kind: string) => {});

    beforeAll(() => {
      db = createDb(url!);
      system = asSystem(db.prisma);
    });
    beforeEach(async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      signal.mockClear();
      identity = await runAsSystem("batch owner", () =>
        provisionMessagingIdentity(db.prisma, {
          provider: "fixture",
          address: `batch-${randomUUID()}`,
        }),
      );
      owner = { ...identity, email: "reader@example.test", isDeploymentOwner: false };
      const { userId, spaceId, threadId, botId } = identity;
      run = await system.run.create({
        data: {
          userId,
          spaceId,
          threadId,
          botId,
          trigger: "user",
          status: "running",
          prompt: "Save the sample rows",
          startedAt: new Date(),
          leaseOwner: "worker",
          leaseFence: 5,
          leaseExpiresAt: new Date(Date.now() + 60_000),
        },
      });
      elapsed = 0;
      vi.spyOn(performance, "now").mockImplementation(() => elapsed);
    });
    afterEach(async () => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      await system.messagingIdentity.deleteMany({ where: { userId: owner.userId } });
      await system.organization.deleteMany({ where: { id: owner.spaceId } });
      await system.user.deleteMany({ where: { id: owner.userId } });
    });
    afterAll(async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    });
    const start = (count = 12, fence = 5) =>
      recordBatch({ prisma: db.prisma, events: { publishSpaceChange: signal } }, run, fence, count);
    const read = async () =>
      (await listSpaceRuns(db.prisma, owner, "active", undefined, undefined, true)).find(
        (item) => item.runId === run.id,
      )?.home?.progress;
    const stored = async () =>
      (
        await db.prisma.$queryRaw<
          { done: number }[]
        >`SELECT done FROM pilot_record_progress WHERE run_id=${run.id}`
      ).map((row) => row.done);
    it("reports only a committed prefix from a slow batch and clears it on exit", () =>
      runAsTenant(owner, async () => {
        const batch = start()!;
        await batch.beforeNext(0);
        await batch.beforeNext(1);
        expect(await stored()).toEqual([]);
        expect(signal).not.toHaveBeenCalled();
        elapsed += 410;
        await batch.beforeNext(3);
        expect(await read()).toMatchObject({ done: 3, total: 12, unit: "rows" });
        expect(signal).toHaveBeenCalledWith(recordProgressScope(owner), "homeProgress");
        const ordinary = await listSpaceRuns(db.prisma, owner, "active");
        expect(ordinary[0]).not.toHaveProperty("home");
        await batch.beforeNext(5);
        expect(signal).toHaveBeenCalledTimes(1);
        elapsed += 410;
        await batch.beforeNext(8);
        expect(await read()).toMatchObject({ done: 8, total: 12 });
        await batch.end();
        expect(await stored()).toEqual([]);
        expect(await read()).toBeUndefined();
        expect(signal).toHaveBeenCalledTimes(3);
      }));

    it("omits a private count from an unrelated actor, an invisible job and a reserved chat", async () => {
      const batch = start()!;
      elapsed += 410;
      await runAsTenant(owner, async () => {
        await batch.beforeNext(2);
        expect(await stored()).toEqual([2]);
        expect((await activeRecordProgress(db.prisma, owner, ["different"])).size).toBe(0);
        await system.$executeRaw`INSERT INTO secondfire_restricted_memory_threads (thread_id) VALUES (${identity.threadId})`;
        expect(await read()).toBeUndefined();
      });
      for (const actor of [
        { ...owner, spaceId: randomUUID() },
        { ...owner, userId: randomUUID() },
      ]) {
        await runAsTenant(actor, async () => {
          expect(await stored()).toEqual([]);
          expect((await activeRecordProgress(db.prisma, actor, [run.id])).size).toBe(0);
        });
      }
    });

    it("does not combine overlapping calls or let one completion clear the other", () =>
      runAsTenant(owner, async () => {
        const first = start(24)!;
        const second = start(4)!;
        elapsed += 500;
        await first.beforeNext(15);
        await second.beforeNext(1);
        expect(await read()).toBeUndefined();
        await first.end();
        expect(await read()).toMatchObject({ done: 1, total: 4 });
      }));

    it("ignores an earlier attempt, including a delayed clear or update", () =>
      runAsTenant(owner, async () => {
        const previous = start(6)!;
        elapsed += 500;
        await previous.beforeNext(2);
        expect(await read()).toMatchObject({ done: 2, total: 6 });
        await system.run.update({ where: { id: run.id }, data: { leaseFence: 6 } });
        expect(await read()).toBeUndefined();
        const next = start(20, 6)!;
        elapsed += 500;
        await next.beforeNext(3);
        await previous.beforeNext(5);
        await previous.end();
        expect(await read()).toMatchObject({ done: 3, total: 20 });
        await system.run.update({ where: { id: run.id }, data: { leaseExpiresAt: new Date(0) } });
        expect(await read()).toBeUndefined();
      }));

    it("stops showing counts after a crash or when the job stops", () =>
      runAsTenant(owner, async () => {
        const batch = start()!;
        elapsed += 500;
        await batch.beforeNext(5);
        await system.$executeRaw`UPDATE pilot_record_progress SET expires_at=now() - interval '1 second' WHERE run_id=${run.id}`;
        expect(await read()).toBeUndefined();
        elapsed += 500;
        await batch.beforeNext(6);
        expect(await read()).toMatchObject({ done: 6 });
        await system.run.update({ where: { id: run.id }, data: { status: "queued" } });
        expect(await read()).toBeUndefined();
      }));

    it("has no count for one row or outside the pilot", () =>
      runAsTenant(owner, async () => {
        expect(start(1)).toBeUndefined();
        const batch = start()!;
        elapsed += 500;
        await batch.beforeNext(2);
        vi.stubEnv("SECONDFIRE_PILOT", "0");
        expect(start()).toBeUndefined();
        expect(await read()).toBeUndefined();
      }));
  },
);
