import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { FakeSandboxProvider, LocalAgentHomeStore } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { asSystem, createDb, createThreadEvents } from "@secondfire/db";
import { MarkdownMemoryStore } from "@secondfire/memory";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const enabled =
  process.env.VERIFY_DATABASE && runtimeUrl && migrationUrl && runtimeUrl !== migrationUrl;

describe.skipIf(!enabled)("waking a computer a Pilot Stop turned off (PostgreSQL)", () => {
  const suffix = randomBytes(4).toString("hex");
  const organizationId = `pilot-wake-org-${suffix}`;
  const spaceId = `pilot-wake-space-${suffix}`;
  const userId = `pilot-wake-user-${suffix}`;
  const botId = `pilot-wake-bot-${suffix}`;
  const computerId = `pilot-wake-computer-${suffix}`;
  let owner: ReturnType<typeof createDb>;
  let app: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let dataDir: string;
  const sandbox = new FakeSandboxProvider();
  const jobs = {
    cancel: vi.fn(async () => undefined),
    enqueue: vi.fn(async () => undefined),
    enqueueIn: vi.fn(async () => undefined),
    enqueueManyIn: vi.fn(async () => undefined),
    cancelIn: vi.fn(async () => undefined),
    close: vi.fn(),
  };
  const actor: Actor = {
    spaceId,
    userId,
    email: `${userId}@secondfire.test`,
    isDeploymentOwner: false,
  };
  const client = () =>
    createRouterClient(
      createRouter({
        prisma: app.prisma,
        env: {},
        events: createThreadEvents(app.prisma),
        memory: new MarkdownMemoryStore(app.prisma),
        jobs,
        sandbox,
        home: new LocalAgentHomeStore(dataDir),
        dataDir,
        artifacts: { put: vi.fn(), remove: vi.fn(async () => undefined) },
        memoryProviders: { resolve: vi.fn(async () => null) },
      } as unknown as RouterDeps),
      { context: { actor } },
    );
  const seed = {
    operationId: "seed",
    traceId: "seed",
    spaceId,
    userId,
    botId,
    signal: new AbortController().signal,
  };
  /** The database still calls the computer running, from before the Stop. */
  const running = () =>
    system.computer.update({
      where: { id: computerId },
      data: {
        state: "running",
        providerRef: `fake-${botId}`,
        runningSince: new Date(Date.now() - 60_000),
      },
    });
  const burn = (provedAt: Date | null) =>
    system.$executeRaw`
      INSERT INTO secondfire_pilot_burned_starts
        (computer_id, boot, space_id, bot_id, user_id, computer, proved_at)
      VALUES (${computerId}, ${randomBytes(4).toString("hex")}, ${spaceId}, ${botId}, ${userId},
        ${JSON.stringify({ id: `fake-${botId}`, botId, kind: "fake" })}::jsonb, ${provedAt})`;

  beforeAll(async () => {
    owner = createDb(migrationUrl!);
    app = createDb(runtimeUrl!, { poolMax: 4 });
    system = asSystem(owner.prisma);
    dataDir = await mkdtemp(join(process.cwd(), ".pilot-wake-test-"));
    const createdAt = new Date();
    await system.organization.create({
      data: { id: organizationId, name: "Prova", slug: organizationId, createdAt },
    });
    await system.space.create({ data: { id: spaceId, organizationId, name: "Prova" } });
    await system.user.create({
      data: { id: userId, name: "Prova", email: `${userId}@secondfire.test`, emailVerified: true },
    });
    await system.member.create({
      data: { id: `${userId}-member`, organizationId, userId, role: "owner", createdAt },
    });
    await system.spaceMember.create({
      data: { id: `${userId}-space`, spaceId, organizationId, userId, role: "owner", createdAt },
    });
    await system.computer.create({
      data: {
        id: computerId,
        spaceId,
        userId,
        kind: "fake",
        scope: "dedicated",
        scopeKey: `bot:${botId}`,
        homeKey: botId,
      },
    });
    await system.bot.create({
      data: { id: botId, spaceId, userId, name: "Contabilità", color: "#000", computerId },
    });
    // The provider still has the computer, so a quick reuse would find it and answer.
    await sandbox.provision({ botId, homePath: dataDir }, seed);
  });
  beforeEach(() => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    if (!owner) return;
    await system.space.deleteMany({ where: { id: spaceId } });
    await system.user.deleteMany({ where: { id: userId } });
    await system.organization.deleteMany({ where: { id: organizationId } });
    await owner.prisma.$disconnect();
    await owner.pool.end();
    await app.prisma.$disconnect();
    await app.pool.end();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  it("turns the wake away while a Stop is unconfirmed", async () => {
    await running();
    await burn(null);
    const provision = vi.spyOn(sandbox, "provision");
    // The computer cannot confirm the Stop: the wake is refused and nothing reuses the computer.
    await expect(client().computer.boot({ botId })).rejects.toThrow(
      "has not confirmed an earlier Stop",
    );
    expect(provision).not.toHaveBeenCalled();
    provision.mockRestore();
  });

  it("starts the computer again once the Stop is proved, instead of answering from the row", async () => {
    const provision = vi.spyOn(sandbox, "provision");
    // Proved since the computer last started, which the row still calls running.
    await system.$executeRaw`
      UPDATE secondfire_pilot_burned_starts SET proved_at = now() WHERE computer_id = ${computerId}`;
    await sandbox.stop(
      { id: `fake-${botId}`, botId, kind: "fake", providerRef: `fake-${botId}` },
      seed,
    );
    await running();
    await client().computer.boot({ botId });
    expect(provision).toHaveBeenCalled();
    provision.mockRestore();
  });

  describe("restarting it", () => {
    const boot = randomBytes(4).toString("hex");
    const restart = () => client().computer.restart({ botId, expectedComputerId: computerId });
    /** The supervisor's side: which start still runs, and whether the container is there. */
    const machine = { runs: false, there: true };
    const provisioned: Array<string | undefined> = [];
    let ordinaryStop: ReturnType<typeof vi.spyOn>;
    beforeEach(async () => {
      Object.assign(machine, { runs: false, there: true });
      provisioned.length = 0;
      await system.$executeRaw`
        DELETE FROM secondfire_pilot_burned_starts WHERE computer_id = ${computerId}`;
      await system.$executeRaw`
        INSERT INTO secondfire_pilot_burned_starts
          (computer_id, boot, space_id, bot_id, user_id, computer)
        VALUES (${computerId}, ${boot}, ${spaceId}, ${botId}, ${userId},
          ${JSON.stringify({ id: `fake-${botId}`, botId, kind: "fake" })}::jsonb)`;
      await sandbox.stop(
        { id: `fake-${botId}`, botId, kind: "fake", providerRef: `fake-${botId}` },
        seed,
      );
      await running();
      const provision = sandbox.provision.bind(sandbox);
      vi.spyOn(sandbox, "provision").mockImplementation(async (request, context) => {
        provisioned.push(context.pilotKeep);
        if (context.pilotKeep && !machine.there)
          throw new Error(
            'sandbox provision failed: 409 {"ok":false,"error":"pilot_computer_gone"}',
          );
        return provision(request, context);
      });
      ordinaryStop = vi.spyOn(sandbox, "stop");
      Object.assign(sandbox, {
        pageBrowser: async (_computer: unknown, command: { command: string }) => {
          if (command.command === "freefall_boot") return { ok: false };
          return machine.runs ? { ok: false } : { ok: true, stopped: true };
        },
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      Reflect.deleteProperty(sandbox, "pageBrowser");
    });

    it("starts the same computer again as it is, without the stop that takes its network away", async () => {
      const status = await restart();
      expect(status).toMatchObject({ state: "running" });
      expect(status).not.toHaveProperty("temporaryFilesLost");
      expect(provisioned).toEqual([`fake-${botId} ${boot}`]);
      expect(ordinaryStop).not.toHaveBeenCalled();
    });

    it("starts nothing while the computer has not proved it stopped", async () => {
      machine.runs = true;
      await expect(restart()).rejects.toThrow("has not confirmed an earlier Stop");
      expect(provisioned).toEqual([]);
    });

    it("starts a new computer only on restart once the old one is gone, and says its temporary files are lost", async () => {
      machine.there = false;
      // A Docker computer's personal folder lives outside it; this one's was saved.
      await system.computer.update({
        where: { id: computerId },
        data: { homeRevision: "saved", homeRevisionAt: new Date() },
      });
      await expect(client().computer.boot({ botId })).rejects.toThrow("is no longer there");
      expect(provisioned).toEqual([`fake-${botId} ${boot}`]);
      expect(await restart()).toMatchObject({ state: "running", temporaryFilesLost: true });
      expect(provisioned.at(-1)).toBeUndefined();
      // It is a computer like any other from here on.
      await client().computer.boot({ botId });
    });
  });
});
