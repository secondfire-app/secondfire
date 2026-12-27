import { randomBytes } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { ComputerRef } from "@rakazo/adapter-kit";
import { FakeSandboxProvider } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { SCREEN_TARGET_ENDPOINT, SCREEN_VISITOR_HEADER } from "@rakazo/core/node/screen-capability";
import { deferred } from "@rakazo/core/test-async";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, createThreadEvents, setBotAccess } from "@rakazo/db";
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
    /** Every statement the server ran on the database. */
    let statements = 0;
    /** Each computer a screen or a picture was asked of. */
    let asked: string[];
    const sandbox = new FakeSandboxProvider();
    const screens = new Hono();

    /** The sign-in each person asks with. */
    const signIn = (userId: string) => `${userId}-session`;
    const signedIn = (userId: string) =>
      system.session.upsert({
        where: { id: signIn(userId) },
        update: {},
        create: {
          id: signIn(userId),
          userId,
          token: signIn(userId),
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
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
        { context: { actor, sessionId: signIn(userId), browserSessionCookie: signIn(userId) } },
      );
    };
    const look = async (userId: string, bot = botId) => {
      asked = [];
      const { url } = await client(userId).computer.screenUrl({ botId: bot, viewOnly: true });
      return { url, asked };
    };
    /** What the web server is told, for the connection that stays open or for a page opened with `cookie`. */
    const opens = async (url: string | null, cookie?: string) => {
      const { pathname } = new URL(url!);
      const socket = pathname.replace(/[^/]+$/, "websockify");
      const reply = await screens.request(SCREEN_TARGET_ENDPOINT, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
          ...(cookie && { [SCREEN_VISITOR_HEADER]: cookie }),
        },
        body: JSON.stringify({ path: cookie === undefined ? socket : pathname }),
      });
      return reply.status;
    };
    const ON = { id: PILOT, botId: `pilot-${botId}`, boot: "on-1" };
    /** A job of `userId` that has its own computer, as it is while it works. */
    async function working(userId: string, starting = false) {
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
          ${JSON.stringify({ ...(!starting && ON), job })}::jsonb)`;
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
      app = createDb(runtimeUrl!, { poolMax: 4, onQuerySuccess: () => (statements += 1) });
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
      // Its cookie is its sign-in's own name here.
      mountScreenTarget(screens, app.prisma, secret, async (cookie) => cookie || undefined);
    });
    beforeEach(async () => {
      await signedIn(owner);
      await signedIn(colleague);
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

    it("shows the bot's while the computer of the job is still being turned on", async () => {
      const over = await working(owner, true);
      expect((await look(owner)).asked).toEqual([shared]);
      await over();
    });

    it("never shows the bot's screen in place of one that does not answer", async () => {
      const over = await working(owner);
      vi.mocked(sandbox.connectScreen).mockRejectedValueOnce(new Error("No answer"));
      expect((await look(owner)).url).toBeNull();
      await over();
    });

    it("opens the page only in the browser of the sign-in that got the link", async () => {
      const over = await working(owner);
      const { url } = await look(owner);
      expect(await opens(url, signIn(owner))).toBe(200);
      expect(await opens(url, signIn(colleague))).toBe(403);
      expect(await opens(url, "")).toBe(403);
      await over();
    });

    it("closes it once its person signed out or moved to another account", async () => {
      const over = await working(owner);
      const { url } = await look(owner);
      expect(await opens(url)).toBe(200);
      // As the switch writes it on the account it leaves.
      await system.session.update({
        where: { id: signIn(owner) },
        data: { updatedAt: new Date() },
      });
      expect(await opens(url)).toBe(403);

      const again = await look(owner);
      expect(await opens(again.url)).toBe(200);
      await system.session.delete({ where: { id: signIn(owner) } });
      expect(await opens(again.url)).toBe(403);
      expect((await look(owner)).url).toBeNull();
      await over();
    });

    it("closes it, and keeps a late picture, once its person may not use that bot any more", async () => {
      const restrict = (userIds: string[]) =>
        setBotAccess(
          system,
          { spaceId, userId: owner },
          {
            botId,
            access: "selected",
            members: userIds.map((userId) => ({ userId, role: "user" as const })),
          },
        );
      await restrict([colleague]);
      const over = await working(colleague);
      const { url } = await look(colleague);
      expect(await opens(url)).toBe(200);
      expect((await client(colleague).computer.preview({ botId })).image).toContain("base64");

      const taken = deferred<never>();
      vi.mocked(sandbox.observe).mockReturnValueOnce(taken.promise);
      const late = client(colleague).computer.preview({ botId });
      await vi.waitFor(() => expect(sandbox.observe).toHaveBeenCalledTimes(2));
      await restrict([]);
      taken.resolve({ image: "cGljdHVyZQ==", mimeType: "image/png" } as never);
      expect((await late).image).toBeNull();
      expect(await opens(url)).toBe(403);
      await over();
      await system.bot.update({ where: { id: botId }, data: { access: "space" } });
    });

    it("asks nothing more of the database for a bot that has Pilot off", async () => {
      const costs = async (lab: string) => {
        vi.stubEnv("SECONDFIRE_COMPUTER_LAB", lab);
        const counted = async <T>(act: () => Promise<T>) => {
          statements = 0;
          return [await act(), statements] as const;
        };
        const [{ url }, link] = await counted(() => look(owner, otherBot));
        const [status, recheck] = await counted(() => opens(url));
        const [{ image }, picture] = await counted(() =>
          client(owner).computer.preview({ botId: otherBot }),
        );
        expect([status, image]).toEqual([200, expect.stringContaining("base64")]);
        return { link, recheck, picture };
      };
      const without = await costs("0");
      for (const count of Object.values(without)) expect(count).toBeGreaterThan(0);
      expect(await costs("1")).toEqual(without);
    });

    it("still names the run that has the bot's computer, read together with Pilot", async () => {
      const lease = { computerId: own("computer-2"), botId: otherBot, runId: own("run"), fence: 7 };
      const names = async (lab: string, expiresAt: number) => {
        vi.stubEnv("SECONDFIRE_COMPUTER_LAB", lab);
        await system.computerExecutionLease.deleteMany({ where: { botId: otherBot } });
        await system.computerExecutionLease.create({
          data: { ...lease, expiresAt: new Date(expiresAt) },
        });
        await look(owner, otherBot);
        await client(owner).computer.preview({ botId: otherBot });
        return [sandbox.connectScreen, sandbox.observe].map(
          (ask) => vi.mocked(ask).mock.lastCall?.at(-1) as { screenLeaseId?: string },
        );
      };
      const soon = Date.now() + 60_000;
      const [link, picture] = await names("0", soon);
      expect(link?.screenLeaseId).toBeDefined();
      expect((await names("1", soon)).map((context) => context.screenLeaseId)).toEqual([
        link?.screenLeaseId,
        picture?.screenLeaseId,
      ]);
      expect((await names("1", Date.now() - 1000)).map((one) => one.screenLeaseId)).toEqual([
        undefined,
        undefined,
      ]);
      await system.computerExecutionLease.deleteMany({ where: { botId: otherBot } });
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
