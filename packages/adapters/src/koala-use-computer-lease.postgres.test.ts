import { koalaComputerForWork, runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  acquireComputerExecutionLease,
  acquireDedicatedScreenLeaseFence,
} from "./computers/computer-lifecycle.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala shared computer across private chats", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    await runAsSystem("invented computer and completed private run lease", async () => {
      await f.db.computer.create({
        data: {
          id: f.id("computer"),
          spaceId: f.id("space"),
          userId: f.id("T"),
          kind: "fake",
          scope: "team",
          scopeKey: f.id("scope"),
          homeKey: f.id("home"),
        },
      });
      await f.db.bot.update({ where: { id: f.id("bot") }, data: { computerId: f.id("computer") } });
      await f.db.computerExecutionLease.create({
        data: {
          computerId: f.id("computer"),
          botId: f.id("bot"),
          runId: f.runs.M.id,
          fence: 1,
          expiresAt: new Date(0),
        },
      });
      await f.db.run.update({
        where: { id: f.runs.N.id },
        data: {
          status: "running",
          leaseOwner: "worker",
          leaseFence: 1,
          leaseExpiresAt: new Date(Date.now() + 60_000),
        },
      });
    });
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  it("reclaims an expired execution lease without granting access to the previous private run", async () => {
    await runAsTenant(f.runs.N, async () => {
      expect(await f.db.run.findUnique({ where: { id: f.runs.M.id } })).toBeNull();
      const lease = await acquireComputerExecutionLease(f.db, {
        computerId: f.id("computer"),
        botId: f.id("bot"),
        runId: f.runs.N.id,
        workerId: "worker",
        runFence: 1,
      });
      expect(lease).toMatchObject({ runId: f.runs.N.id, fence: 2 });
      expect(await f.db.run.findUnique({ where: { id: f.runs.M.id } })).toBeNull();
    });
  });
  it("riprende soltanto il disco dei destinatari del lavoro anche con un turno precedente invisibile", async () => {
    const run = f.runs.N;
    const { own, other } = await runAsSystem(
      "prepare the two audience disks and an expired lease",
      async () => {
        const base = await f.db.computer.findUniqueOrThrow({ where: { id: f.id("computer") } });
        const own = await koalaComputerForWork(f.db, { ...run, runId: run.id }, base);
        const other = await koalaComputerForWork(f.db, { ...f.runs.M, runId: f.runs.M.id }, base);
        await f.db.computerExecutionLease.create({
          data: {
            computerId: own.id,
            botId: run.botId,
            runId: f.runs.M.id,
            fence: 3,
            expiresAt: new Date(0),
          },
        });
        await f.db.run.update({
          where: { id: run.id },
          data: {
            status: "running",
            leaseOwner: "worker",
            leaseFence: 1,
            leaseExpiresAt: new Date(Date.now() + 60_000),
          },
        });
        return { own, other };
      },
    );
    const acquire = (computerId: string) =>
      acquireDedicatedScreenLeaseFence(f.db, {
        computerId,
        runId: run.id,
        botId: run.botId,
        workerId: "worker",
        runFence: 1,
      });
    await runAsTenant(run, async () => {
      await expect(acquire(other.id)).rejects.toThrow();
      expect(await acquire(own.id)).toMatchObject({ computerId: own.id, fence: 4 });
      expect(await f.db.run.findUnique({ where: { id: f.runs.M.id } })).toBeNull();
    });
  });
});
