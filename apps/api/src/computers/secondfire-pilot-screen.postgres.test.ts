import { randomBytes, randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { BackgroundJob, ComputerRef } from "@secondfire/adapter-kit";
import { FakeSandboxProvider } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import {
  openScreenCapability,
  SCREEN_TARGET_ENDPOINT,
  SCREEN_VISITOR_HEADER,
} from "@secondfire/core/node/screen-capability";
import type {
  PilotScreenAnswer,
  PilotScreenUse,
} from "@secondfire/core/node/secondfire-pilot-screen";
import { SCREEN_KEY_HEADER } from "@secondfire/core/node/secondfire-pilot-screen";
import { deferred } from "@secondfire/core/test-async";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  leavePilotSite,
  pilotHistory,
  setBotAccess,
} from "@secondfire/db";
import { runWithWebAliasTransitionOrigin } from "@secondfire/secondfire/web-alias-access";
import { Hono } from "hono";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { mountScreenTarget } from "./screen-proxy.js";
import { assertNoPilotTurn } from "./secondfire-pilot-screen.js";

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
    /** What was left to do together with a change. */
    let later: BackgroundJob[] = [];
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
    const client = (userId: string, phone = false) => {
      const actor: Actor = {
        spaceId,
        userId,
        email: `${userId}@secondfire.test`,
        isDeploymentOwner: false,
      };
      return createRouterClient(
        createRouter({
          prisma: app.prisma,
          env: { screenProxySecret: secret, webOrigin: "https://app.example" },
          events: createThreadEvents(app.prisma),
          jobs: {
            enqueue: async () => {},
            enqueueIn: async (_tx: unknown, job: BackgroundJob) => void later.push(job),
            cancel: async () => {},
          },
          sandbox,
        } as unknown as RouterDeps),
        {
          context: {
            actor,
            sessionId: signIn(userId),
            ...(!phone && { browserSessionCookie: signIn(userId) }),
          },
        },
      );
    };
    const look = async (userId: string, bot = botId) => {
      asked = [];
      const { url } = await client(userId).computer.screenUrl({ botId: bot, viewOnly: true });
      return { url, asked };
    };
    const told = async (path: string, use?: PilotScreenUse, cookie?: string, key?: string) => {
      const reply = await screens.request(SCREEN_TARGET_ENDPOINT, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
          ...(cookie && { [SCREEN_VISITOR_HEADER]: cookie }),
          ...(key && { [SCREEN_KEY_HEADER]: key }),
        },
        body: JSON.stringify({ path, use }),
      });
      const said = reply.ok ? ((await reply.json()) as PilotScreenAnswer) : {};
      return { status: reply.status, ...said };
    };
    const socketOf = (url: string | null) => new URL(url!).pathname.replace(/[^/]+$/, "websockify");
    /** What the web server is told, for the connection that stays open or for a page opened with `cookie`. */
    const opens = async (url: string | null, cookie?: string) =>
      cookie === undefined
        ? (await told(socketOf(url), "recheck")).status
        : (await page(url, cookie)).status;
    const page = (url: string | null, cookie?: string) =>
      told(new URL(url!).pathname, "page", cookie);
    const connects = async (url: string | null, ticket?: string) =>
      (await told(`${socketOf(url)}${ticket ? `?ticket=${ticket}` : ""}`, "socket")).status;
    const ON = { id: PILOT, botId: `pilot-${botId}`, boot: "on-1" };
    /** A job of `userId` that has its own computer, as it is while it works. */
    async function working(userId: string, starting = false, person?: true) {
      const scope = { spaceId, userId, botId };
      const thread = await system.thread.findFirst({ where: { botId } });
      const at = { ...scope, threadId: thread!.id };
      const run = await system.run.create({
        data: { ...at, prompt: "Ordine 12", trigger: "user", status: "running" },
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
          ${JSON.stringify({ ...(!starting && ON), job, person })}::jsonb)`;
      await system.$executeRaw`
        INSERT INTO pilot_work
          (run_id, effect_id, space_id, user_id, bot_id, computer_id, boot, activation, sites,
            expires_at)
        SELECT ${run.id}, ${job}, ${spaceId}, ${userId}, ${botId}, ${computerId}, 'start-1',
          activation, ARRAY['https://shop.example'], now() + interval '10 minutes'
        FROM secondfire_pilot_bots WHERE bot_id = ${botId}`;
      return () => system.$executeRaw`DELETE FROM pilot_work WHERE run_id = ${run.id}`;
    }

    /** The same job once it asked its person to sign in: Pilot's browser is theirs until they answer the card. */
    async function theirTurn(userId: string, minutes = 10) {
      const over = await working(userId, false, true);
      const { id: runId, threadId } = await system.run.findFirstOrThrow({
        where: { botId, userId },
        orderBy: { createdAt: "desc" },
      });
      const { id: job } = await system.externalEffect.findFirstOrThrow({ where: { runId } });
      const site = "https://posta.example";
      const expiresAt = Date.now() + minutes * 60_000;
      const turn = await system.externalEffect.create({
        data: {
          spaceId,
          runId,
          kind: "pilot_work",
          idempotencyKey: `${runId}-turn`,
          status: "intended",
          request: {
            pilot: {
              computerId: own("computer"),
              boot: "start-1",
              job,
              expiresAt,
              signIn: { site, left: 60_000 },
            },
          },
        },
      });
      await system.run.update({ where: { id: runId }, data: { status: "waiting_input" } });
      await system.$executeRaw`
        INSERT INTO pilot_history (id, space_id, thread_id, run_id, user_id, bot_id, site, action,
          result, consent, confirmed_by, confirmed_at)
        VALUES (${job}, ${spaceId}, ${threadId}, ${runId}, ${userId}, ${botId}, ${site}, 'job',
          'allowed', 'job', ${userId}, now())`;
      await system.message.create({
        data: {
          threadId,
          runId,
          seq: await system.message.count({ where: { threadId } }),
          role: "bot",
          blocks: [
            {
              kind: "ask",
              approvalEffectId: turn.id,
              computerProposal: true,
              pilotSignIn: { site },
              text: "Sign in",
              status: "pending",
              actions: [
                { id: "allow", label: "I'm done" },
                { id: "deny", label: "Skip" },
              ],
            },
          ],
        },
      });
      const answered = async () =>
        (await system.externalEffect.findUniqueOrThrow({ where: { id: turn.id } })).status;
      return { over, runId, turn: turn.id, threadId, answered };
    }
    const drive = async (userId: string) => {
      asked = [];
      const { url } = await client(userId).computer.screenUrl({ botId });
      return { url, asked };
    };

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
          data: { id, name: "Prova", email: `${id}@secondfire.test`, emailVerified: true },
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
      asked = [];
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

    it("connects only a page that was opened, and each one once", async () => {
      const over = await working(owner);
      const { url } = await look(owner);
      const { ticket } = await page(url, signIn(owner));
      expect(ticket).toEqual(expect.any(String));
      // Somebody who has the link, and a page of another link of the same person.
      expect(await connects(url)).toBe(403);
      expect(await connects((await look(owner)).url, ticket)).toBe(403);
      // The computer never learns of the ticket.
      const connected = await told(`${socketOf(url)}?ticket=${ticket}`, "socket");
      expect(connected).toMatchObject({ status: 200, path: "/websockify?view_only=true" });
      expect(await connects(url, ticket)).toBe(403);
      // It opens nothing later either.
      const { ticket: late } = await page(url, signIn(owner));
      await system.verification.updateMany({
        where: { identifier: { startsWith: "pilot-screen-ticket:" } },
        data: { expiresAt: new Date(Date.now() - 1) },
      });
      expect(await connects(url, late)).toBe(403);
      // A web server that does not say what a request is for, or says that the page is something else.
      const path = new URL(url!).pathname;
      expect((await told(socketOf(url))).status).toBe(403);
      expect((await told(path, "asset", signIn(owner))).status).toBe(403);
      expect((await told(path.replace("embed.html", "core/rfb.js"), "asset")).status).toBe(200);
      await over();
    });

    it("opens a phone's link for the app that has its key, and uses nothing up", async () => {
      const over = await working(owner);
      const link = () => client(owner, true).computer.screenUrl({ botId, viewOnly: true });
      const { url, key } = await link();
      const other = await link();
      // Only the app has it. Whoever reads the link finds its hash at most.
      expect(key).toMatch(/^[\w-]{43}$/);
      expect(JSON.stringify(openScreenCapability(new URL(url!).pathname, secret))).not.toContain(
        key,
      );
      expect(url).not.toContain(key);
      const opened = (shown?: string, at = url) =>
        told(new URL(at!).pathname, "page", signIn(owner), shown);
      // A preview that comes first, a wrong key, and that of another link of the same person.
      for (const shown of [undefined, "", "x".repeat(43), other.key])
        expect(await opened(shown)).toEqual({ status: 403 });
      // The first answer may be lost on its way.
      await opened(key);
      const { ticket } = await opened(key);
      expect(await connects(url, ticket)).toBe(200);
      expect(await connects(url, ticket)).toBe(403);
      expect((await opened(other.key, other.url)).status).toBe(200);
      // A browser shows its cookie, and is given no key.
      expect(Object.keys(await client(owner).computer.screenUrl({ botId }))).toEqual(["url"]);
      await system.session.delete({ where: { id: signIn(owner) } });
      expect((await opened(key)).status).toBe(403);
      await signedIn(owner);
      await over();
      expect((await opened(key)).status).toBe(403);
    });

    it("gives a link at the second address of the server to who came there, when it is encrypted", async () => {
      const over = await working(owner);
      const at = async (second: string | null) => {
        const { url } = await runWithWebAliasTransitionOrigin(second, () =>
          client(owner, true).computer.screenUrl({ botId, viewOnly: true }),
        );
        return new URL(url!).origin;
      };
      expect(await at("https://second.example")).toBe("https://second.example");
      expect(await at("http://second.example")).toBe("https://app.example");
      expect(await at(null)).toBe("https://app.example");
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

    it("gives it to the person who signs in, with their keyboard, and takes it back as they answer", async () => {
      const { over, runId, threadId, turn, answered } = await theirTurn(owner);
      const api = client(owner);
      expect(await api.computer.status({ botId })).toMatchObject({
        takeoverRequested: true,
        pilotSignIn: true,
      });
      expect((await api.computer.status({ botId })).pendingProposal).toBeUndefined();
      expect(await client(colleague).computer.status({ botId })).toMatchObject({
        takeoverRequested: false,
      });
      // Nobody takes a picture of what they do there, not even they.
      asked = [];
      expect((await api.computer.preview({ botId })).image).toBeNull();
      expect(asked).toEqual([]);

      const { leaseId } = await api.computer.takeover({ botId });
      const { url, asked: which } = await drive(owner);
      expect(which).toEqual([PILOT]);
      expect(vi.mocked(sandbox.connectScreen).mock.lastCall![1]).toEqual({
        view: "stream",
        interactive: true,
        controlToken: leaseId,
      });
      expect(url).not.toContain("view_only=true");
      expect(await opens(url, signIn(owner))).toBe(200);
      expect(await opens(url, signIn(colleague))).toBe(403);
      await drive(owner);
      const lines = async () =>
        (await pilotHistory(system, { spaceId, threadId, runId })).filter(
          ({ byPerson }) => byPerson,
        );
      expect(await lines()).toHaveLength(1);
      await expect(client(colleague).computer.takeover({ botId })).rejects.toThrow();

      await api.computer.release({ botId, reason: "done" });
      expect(await answered()).toBe("approved");
      expect(await opens(url)).toBe(403);
      const row = await system.computer.findUniqueOrThrow({ where: { id: own("computer") } });
      expect(row.controlHolder).toBe("none");
      expect(turn).toBeTruthy();
      await over();
    });

    it.each([
      ["they gave it back", 10],
      ["their time is over", -1],
    ])(
      "takes no picture and records nothing once %s, until their browser is gone",
      async (_name, minutes) => {
        const { over, runId } = await theirTurn(owner, minutes);
        const api = client(owner);
        const work = { where: { id: runId }, data: { status: "running" } };
        const records = () =>
          assertNoPilotTurn(system, { spaceId, userId: owner } as Actor, botId, own("computer"));
        // The run goes on, and closing that browser takes a while.
        if (minutes > 0) await api.computer.release({ botId, reason: "done" });
        await system.run.update(work);
        asked = [];
        expect((await api.computer.preview({ botId })).image).toBeNull();
        expect(asked).toEqual([]);
        await expect(records()).rejects.toMatchObject({ code: "CONFLICT" });
        expect(await look(owner)).toEqual({ url: null, asked: [] });
        await system.$executeRaw`
        UPDATE secondfire_pilot_runs SET browser = browser - 'person' WHERE run_id = ${runId}`;
        expect((await api.computer.preview({ botId })).image).toContain("base64");
        expect(asked).toEqual([PILOT]);
        await records();
        await over();
      },
    );

    it("lets nobody watch it from the first moment, not even on a link that is open already", async () => {
      const over = await working(owner);
      const { url } = await look(owner);
      expect(await opens(url)).toBe(200);
      await over();
      const theirs = await theirTurn(owner);
      expect(await opens(url)).toBe(403);
      expect(await look(owner)).toEqual({ url: null, asked: [] });
      // With their hands on it, it is theirs all the same.
      await client(owner).computer.takeover({ botId });
      expect((await drive(owner)).asked).toEqual([PILOT]);
      expect(await look(owner)).toEqual({ url: null, asked: [] });
      expect((await look(colleague)).asked).toEqual([shared]);
      await client(owner).computer.release({ botId, reason: "skipped" });
      await theirs.over();
    });

    it("ends their turn at once when they leave the site they are signing in to", async () => {
      const { over, runId, turn, answered } = await theirTurn(owner);
      const site = "https://posta.example";
      await system.$executeRaw`UPDATE pilot_work SET sites = ARRAY[${site}] WHERE run_id = ${runId}`;
      await client(owner).computer.takeover({ botId });
      const { url } = await drive(owner);
      expect(await opens(url)).toBe(200);
      later = [];
      // Another site changes nothing, nor does a colleague who leaves the same one.
      await client(owner).pilot.leave({ botId, site: "https://shop.example" });
      await client(colleague).pilot.leave({ botId, site });
      expect([await opens(url), later, await answered()]).toEqual([200, [], "intended"]);
      // From that very moment, also before anybody answers their card or closes it.
      await system.$transaction((tx) =>
        leavePilotSite(tx, { spaceId, userId: owner, botId }, site),
      );
      expect([await opens(url), await answered()]).toEqual([403, "intended"]);
      await client(owner).pilot.leave({ botId, site });
      expect(await opens(url)).toBe(403);
      expect(await answered()).toBe("denied");
      // The job is over with that answer: from here on there is only the bot's screen.
      expect((await look(owner)).asked).toEqual([shared]);
      expect(later).toEqual([
        expect.objectContaining({
          name: "pilot.turn-off",
          payload: expect.objectContaining({ runId, browser: ON, person: true, card: turn }),
        }),
      ]);
      expect(later[0]!.availableAt!.getTime()).toBeLessThan(Date.now() + 15_000);
      await client(owner).computer.release({ botId });
      await over();
    });

    it("skips it from the window, and answers nothing for anybody else", async () => {
      const { over, runId, answered } = await theirTurn(owner);
      await expect(
        client(colleague).computer.release({ botId, reason: "done", runId }),
      ).rejects.toThrow();
      expect(await answered()).toBe("intended");
      await client(owner).computer.release({ botId, reason: "skipped" });
      expect(await answered()).toBe("denied");
      await over();
    });

    it("lets nobody drive it once the turn is over, also when that comes while the screen connects", async () => {
      const { over, turn } = await theirTurn(owner);
      const api = client(owner);
      await api.computer.takeover({ botId });
      const { url } = await drive(owner);
      expect(await opens(url)).toBe(200);
      const free = vi.spyOn(sandbox, "setScreenControl");
      vi.mocked(sandbox.connectScreen).mockImplementationOnce(async () => {
        await system.externalEffect.update({ where: { id: turn }, data: { status: "approved" } });
        return { url: "http://127.0.0.1:49152/embed.html" } as never;
      });
      expect((await drive(owner)).url).toBeNull();
      expect(free).toHaveBeenCalledWith(
        expect.objectContaining({ id: PILOT }),
        false,
        expect.anything(),
      );
      expect(await opens(url)).toBe(403);
      // From here on whoever holds the screen has the bot's own, as ever.
      expect((await drive(owner)).asked).toEqual([shared]);
      await api.computer.release({ botId });
      await over();
    });

    it("is over by itself after its ten minutes", async () => {
      const { over } = await theirTurn(owner, -1);
      const api = client(owner);
      await api.computer.takeover({ botId });
      expect((await drive(owner)).asked).toEqual([shared]);
      await api.computer.release({ botId });
      await over();
    });

    it("lists the sites that know them, and forgets one, for that person and bot only", async () => {
      const keep = (userId: string, site: string) => system.$executeRaw`
        INSERT INTO pilot_person_sign_ins (space_id, user_id, bot_id, site, activation, job, turn, ciphertext)
        VALUES (${spaceId}, ${userId}, ${botId}, ${site}, 'on', 'before', 0, 'sealed-nothing')`;
      await keep(owner, "https://posta.example");
      await keep(owner, "https://shop.example");
      await keep(colleague, "https://posta.example");
      const list = (userId: string) => client(userId).pilot.signIns({ botId });
      const all = await list(owner);
      expect(all).toEqual([{ site: "https://posta.example" }, { site: "https://shop.example" }]);
      await client(owner).pilot.leave({ botId, site: "https://posta.example" });
      expect(await list(owner)).toEqual([{ site: "https://shop.example" }]);
      expect(await list(colleague)).toEqual([{ site: "https://posta.example" }]);
      await expect(client(own("stranger")).pilot.signIns({ botId })).rejects.toThrow();
    });

    it("says that a permission is gone only when one went", async () => {
      const [id, grantId] = [randomUUID(), randomUUID()];
      const login = await system.vaultCredential.create({
        data: {
          ...{ id, userId: owner, name: own("shop"), origin: "https://a.example" },
          ...{ auth: { type: "login" }, ciphertext: "x" },
        },
      });
      await system.$executeRaw`
        INSERT INTO pilot_logins (id, space_id, user_id, bot_id, credential_id, saved_at, site,
          activation, grant_id)
        VALUES (${id}, ${spaceId}, ${owner}, ${botId}, ${id}, ${login.updatedAt}, 'https://a.example',
          'on', ${grantId})`;
      const takeBack = (more: { grantId?: string; site?: string }, person = owner) =>
        client(person).freefallRules.remove({ botId, actionKind: "browser_act", ...more });
      const left = () =>
        system.$queryRaw`SELECT grant_id FROM pilot_logins WHERE bot_id = ${botId}`;
      const none = { code: "NOT_FOUND" };
      await expect(takeBack({ grantId: randomUUID() })).rejects.toMatchObject(none);
      await expect(takeBack({ grantId }, colleague)).rejects.toMatchObject(none);
      await expect(takeBack({ site: "https://a.example" })).rejects.toMatchObject(none);
      expect(await left()).toEqual([{ grant_id: grantId }]);
      // A page left open from before it was turned off still shows both kinds.
      const site = "https://b.example";
      await system.$executeRaw`
        INSERT INTO secondfire_freefall_allow_rules (space_id, user_id, bot_id, action_kind, sites)
        VALUES (${spaceId}, ${owner}, ${botId}, 'browser_act', ARRAY[${site}])`;
      const link = await system.vaultCredentialBot.create({
        data: { credentialId: id, userId: owner, spaceId, botId },
      });
      await system.$executeRaw`
        INSERT INTO pilot_sign_ins (link_id, space_id, bot_id, user_id, saved_at, activation, job, yes_id, grant_id)
        VALUES (${link.id}, ${spaceId}, ${botId}, ${owner}, ${login.updatedAt}, 'on', 'before', ${grantId}, ${grantId})`;
      const all = async () => ({
        yes: await left(),
        kept: await system.$queryRaw`SELECT link_id, grant_id FROM pilot_sign_ins WHERE bot_id = ${botId}`,
        rules: await system.$queryRaw`
          SELECT action_kind, sites FROM secondfire_freefall_allow_rules WHERE bot_id = ${botId}`,
      });
      const before = await all();
      expect(before).toMatchObject({ kept: [{ grant_id: grantId }], rules: [{ sites: [site] }] });
      for (const flag of ["SECONDFIRE_PILOT", "SECONDFIRE_COMPUTER_LAB"]) {
        vi.stubEnv(flag, "0");
        for (const shown of [{ grantId }, { site }, {}])
          await expect(takeBack(shown)).rejects.toMatchObject(none);
        vi.stubEnv(flag, "1");
      }
      expect(await all()).toEqual(before);
      expect(await takeBack({ site })).toEqual({ ok: true });
      expect(await takeBack({ grantId })).toEqual({ ok: true });
      expect(await left()).toEqual([]);
      await expect(takeBack({ grantId })).rejects.toMatchObject(none);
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
