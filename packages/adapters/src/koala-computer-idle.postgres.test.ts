import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AdapterContext, JobPublisher } from "@rakazo/adapter-kit";
import type { ThreadEvents } from "@rakazo/db";
import { runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sleepComputerIfIdle } from "./computers/computer-idle.js";
import { provisionComputer } from "./computers/computer-lifecycle.js";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";
import { LocalAgentHomeStore } from "./storage/home.js";

// Koala fork, revisione del Coordinatore (21/11/2026): the idle check runs as the computer's
// owner, and the chat barrier hid from them the turn of a colleague's private chat on that
// computer, so the computer was stopped 5 minutes after it started, in the middle of the turn.
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala idle check of a computer used by a private chat (PostgreSQL runtime role)", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let dataDir: string;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    dataDir = await mkdtemp(path.join(tmpdir(), "koala-computer-idle-"));
    // The computer belongs to N, a colleague who cannot read M's private chat.
    await runAsSystem("invented computer of a colleague", async () => {
      await f.db.computer.create({
        data: {
          id: f.id("computer"),
          spaceId: f.id("space"),
          userId: f.id("N"),
          kind: "fake",
          scope: "team",
          scopeKey: f.id("scope"),
          homeKey: f.id("home"),
        },
      });
      await f.db.bot.update({ where: { id: f.id("bot") }, data: { computerId: f.id("computer") } });
    });
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  function deps() {
    return {
      prisma: f.db,
      sandbox: new FakeSandboxProvider(),
      home: new LocalAgentHomeStore(dataDir),
      jobs: {
        enqueue: vi.fn().mockResolvedValue(undefined),
        cancel: vi.fn().mockResolvedValue(undefined),
        cancelIn: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as JobPublisher,
      events: { append: vi.fn().mockResolvedValue({}) } as unknown as ThreadEvents,
      dataDir,
    };
  }

  async function holdByPrivateRun() {
    await runAsSystem("the invented private run is using the computer", async () => {
      await f.db.run.update({
        where: { id: f.runs.M.id },
        data: {
          status: "running",
          leaseOwner: "worker",
          leaseFence: 1,
          leaseExpiresAt: new Date(Date.now() + 5 * 60_000),
        },
      });
      await f.db.computerExecutionLease.create({
        data: {
          computerId: f.id("computer"),
          botId: f.id("bot"),
          runId: f.runs.M.id,
          fence: 1,
          expiresAt: new Date(Date.now() + 5 * 60_000),
        },
      });
    });
  }

  it("keeps the computer on while another person's private chat turn uses it", async () => {
    const d = deps();
    const owner = { spaceId: f.id("space"), userId: f.id("N") };
    const context: AdapterContext = {
      operationId: "koala-computer-idle-test",
      traceId: "koala-computer-idle-test",
      ...owner,
      signal: new AbortController().signal,
    };
    await runAsTenant(owner, () => provisionComputer(d, f.id("computer"), context));
    await holdByPrivateRun();

    // The background job acts as the computer's owner, who cannot read the private chat.
    await runAsTenant(owner, async () => {
      expect(await f.db.run.findUnique({ where: { id: f.runs.M.id } })).toBeNull();
      await sleepComputerIfIdle(d, f.id("computer"));
    });

    const computer = await runAsSystem("read the invented computer", () =>
      f.db.computer.findUniqueOrThrow({ where: { id: f.id("computer") } }),
    );
    expect(computer.state).toBe("running");
    expect(d.jobs.enqueue).toHaveBeenCalled();
  });
});
