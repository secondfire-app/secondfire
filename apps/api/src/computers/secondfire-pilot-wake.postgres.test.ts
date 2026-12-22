import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { FakeSandboxProvider, LocalAgentHomeStore } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, createThreadEvents } from "@rakazo/db";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
    email: `${userId}@rakazo.test`,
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
      data: { id: userId, name: "Prova", email: `${userId}@rakazo.test`, emailVerified: true },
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
});
