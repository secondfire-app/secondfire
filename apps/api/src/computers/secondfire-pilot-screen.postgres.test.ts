import { randomBytes } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { ComputerRef } from "@rakazo/adapter-kit";
import { FakeSandboxProvider } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { SCREEN_TARGET_ENDPOINT } from "@rakazo/core/node/screen-capability";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, createThreadEvents } from "@rakazo/db";
import { Hono } from "hono";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { mountScreenTarget } from "./screen-proxy.js";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const secret = "fake-screen-secret-at-least-32-characters";

describe.skipIf(!process.env.VERIFY_DATABASE || !runtimeUrl || !migrationUrl)(
  "who watches Pilot's own browser (PostgreSQL)",
  () => {
    const suffix = randomBytes(4).toString("hex");
    const own = (name: string) => `pilot-screen-${name}-${suffix}`;
    const [spaceId, organizationId, owner, colleague] = [
      own("space"),
      own("org"),
      own("owner"),
      own("colleague"),
    ];
    const [botId, otherBot] = [own("bot"), own("other")];
    const PILOT = own("pilot");
    const shared = `fake-${botId}`;
    let migrator: ReturnType<typeof createDb>;
    let app: ReturnType<typeof createDb>;
    let system: PrismaClient;
    /** Each computer a screen or a picture was asked of. */
    let asked: string[];
    const sandbox = new FakeSandboxProvider();
    const screens = new Hono();

    const client = (userId: string) => {
      const actor: Actor = {
        spaceId,
        userId,
        email: `${userId}@rakazo.test`,
        isDeploymentOwner: false,
      };
      return createRouterClient(
        createRouter({
          prisma: app.prisma,
          env: { screenProxySecret: secret, webOrigin: "https://app.example" },
          events: createThreadEvents(app.prisma),
          jobs: { enqueue: async () => {}, cancel: async () => {} },
          sandbox,
        } as unknown as RouterDeps),
        { context: { actor } },
      );
    };
    const look = async (userId: string, bot = botId) => {
      asked = [];
      const { url } = await client(userId).computer.screenUrl({ botId: bot, viewOnly: true });
      return { url, asked };
    };
    const opens = async (url: string | null) => {
      const reply = await screens.request(SCREEN_TARGET_ENDPOINT, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ path: new URL(url!).pathname }),
      });
      return reply.status;
    };
    /** A job of `userId` that has its own computer, as it is while it works. */
    async function working(userId: string) {
      const scope = { spaceId, userId, botId };
      const thread = await system.thread.findFirst({ where: { botId } });
      const at = { ...scope, threadId: thread!.id };
      const task = await system.task.create({
        data: { ...at, prompt: "Ordine 12", status: "running" },
      });
      const run = await system.run.create({
        data: { ...at, taskId: task.id, trigger: "user", status: "running" },
      });
      const { id: job } = await system.externalEffect.create({
        data: {
          spaceId,
          runId: run.id,
          kind: "pilot_work",
          idempotencyKey: run.id,
          status: "executing",
          request: {},
        },
      });
      const computerId = own("computer");
      await system.$executeRaw`
        INSERT INTO secondfire_pilot_runs
          (run_id, space_id, user_id, bot_id, computer_id, computer, boot, browser)
        VALUES (${run.id}, ${spaceId}, ${userId}, ${botId}, ${computerId}, '{}', 'start-1',
          ${JSON.stringify({ id: PILOT, botId: `pilot-${botId}`, boot: "on-1", job })}::jsonb)`;
      await system.$executeRaw`
        INSERT INTO pilot_work
          (run_id, effect_id, space_id, user_id, bot_id, computer_id, boot, activation, sites,
            expires_at)
        SELECT ${run.id}, ${job}, ${spaceId}, ${userId}, ${botId}, ${computerId}, 'start-1',
          activation, ARRAY['https://shop.example'], now() + interval '10 minutes'
        FROM secondfire_pilot_bots WHERE bot_id = ${botId}`;
      return () => system.$executeRaw`DELETE FROM pilot_work WHERE run_id = ${run.id}`;
    }

    beforeAll(async () => {
      migrator = createDb(migrationUrl!);
      app = createDb(runtimeUrl!, { poolMax: 4 });
      system = asSystem(migrator.prisma);
      const createdAt = new Date();
      await system.organization.create({
        data: { id: organizationId, name: "Prova", slug: organizationId, createdAt },
      });
      await system.space.create({ data: { id: spaceId, organizationId, name: "Prova" } });
      for (const id of [owner, colleague]) {
        await system.user.create({
          data: { id, name: "Prova", email: `${id}@rakazo.test`, emailVerified: true },
        });
        const role = id === owner ? "owner" : "member";
        const membership = { organizationId, userId: id, role, createdAt };
        await system.member.create({ data: { id: `${id}-member`, ...membership } });
        await system.spaceMember.create({ data: { id: `${id}-space`, spaceId, ...membership } });
      }
      for (const [bot, computer] of [
        [botId, own("computer")],
        [otherBot, own("computer-2")],
      ] as const) {
        await system.computer.create({
          data: {
            id: computer,
            spaceId,
            userId: owner,
            kind: "fake",
            scope: "dedicated",
            scopeKey: `bot:${bot}`,
            homeKey: bot,
            state: "running",
            providerRef: `fake-${bot}`,
          },
        });
        await system.bot.create({
          data: {
            id: bot,
            spaceId,
            userId: owner,
            name: bot,
            color: "#000",
            computerId: computer,
          },
        });
      }
      await system.$executeRaw`
        INSERT INTO secondfire_pilot_bots (space_id, bot_id, user_id)
        VALUES (${spaceId}, ${botId}, ${owner})`;
      await system.thread.create({ data: { spaceId, userId: owner, botId } });
      mountScreenTarget(screens, app.prisma, secret);
    });
    beforeEach(() => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
      vi.spyOn(sandbox, "connectScreen").mockImplementation(async ({ id }: ComputerRef) => {
        asked.push(id);
        return { url: "http://127.0.0.1:49152/embed.html" } as never;
      });
      vi.spyOn(sandbox, "observe").mockImplementation(async ({ id }: ComputerRef) => {
        asked.push(id);
        return { image: "cGljdHVyZQ==", mimeType: "image/png" } as never;
      });
    });
    afterAll(async () => {
      vi.unstubAllEnvs();
      if (!migrator) return;
      await system.space.deleteMany({ where: { id: spaceId } });
      await system.user.deleteMany({ where: { id: { in: [owner, colleague] } } });
      await system.organization.deleteMany({ where: { id: organizationId } });
      for (const db of [migrator, app]) {
        await db.prisma.$disconnect();
        await db.pool.end();
      }
    });

    it("shows it only to the person whose job it is, only during the job, and only for that bot", async () => {
      const before = await look(owner);
      expect(before.asked).toEqual([shared]);
      expect(await opens(before.url)).toBe(200);

      const over = await working(owner);
      const during = await look(owner);
      expect(during.asked).toEqual([PILOT]);
      expect(await opens(during.url)).toBe(200);
      // The link from before showed the bot's screen: during the job the person looks at Pilot's.
      expect(await opens(before.url)).toBe(403);
      asked = [];
      await client(owner).computer.preview({ botId });
      expect(asked).toEqual([PILOT]);

      // A colleague who works with the same bot, and the same person looking at another bot.
      const theirs = await look(colleague);
      expect(theirs.asked).toEqual([shared]);
      expect(await opens(theirs.url)).toBe(200);
      asked = [];
      await client(colleague).computer.preview({ botId });
      expect(asked).toEqual([shared]);
      expect((await look(owner, otherBot)).asked).toEqual([`fake-${otherBot}`]);

      // A link never outlives its job.
      await over();
      expect(await opens(during.url)).toBe(403);
      expect((await look(owner)).asked).toEqual([shared]);
    });

    it("never shows the bot's screen in place of one that does not answer", async () => {
      const over = await working(owner);
      vi.mocked(sandbox.connectScreen).mockRejectedValueOnce(new Error("No answer"));
      expect((await look(owner)).url).toBeNull();
      await over();
    });

    it("closes it to a person who lost the right to that bot", async () => {
      const over = await working(colleague);
      const { url } = await look(colleague);
      expect(await opens(url)).toBe(200);
      await system.member.updateMany({
        where: { organizationId, userId: colleague },
        data: { role: "guest" },
      });
      expect(await opens(url)).toBe(403);
      await over();
    });
  },
);
