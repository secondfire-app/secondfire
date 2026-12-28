import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentRunRequest, ComputerRef, PageBrowserCommand } from "@secondfire/adapter-kit";
import { BACKGROUND_HELPER_TRIGGER, PILOT_HELD_RUN_ERROR } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  freefallAccess,
  Prisma,
  provisionMessagingIdentity,
  revokeOrganizationMember,
  runAsSystem,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRealtimeFanout } from "../../../notifications/realtime.js";
import { FakeSandboxProvider } from "../../../providers/computer/fake/fake-sandbox.js";
import { ScriptedAgentRuntime } from "../../../runtime/scripted-runtime.js";
import { LocalAgentHomeStore } from "../../../storage/home.js";
import { createRunExecutor } from "../../executor/executor.js";
import { openForRun } from "./pilot-choice.js";
import { readPilotSetting } from "./pilot-receivers.js";
import { stopGuestPilot, switchPilot } from "./pilot-switch.js";
import { PILOT_GUEST, PILOT_OFF, PILOT_ON_LATER } from "./secondfire-engine.prompt.js";

const url = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE === "1" && url ? describe : describe.skip;

const done = async () => undefined;
const SEEN = "saw the screen";
const HELD = { status: "failed", error: PILOT_HELD_RUN_ERROR };
const WHO = ["owner", "colleague", "guest", "routine", "helper", "other bot"] as const;
type Who = (typeof WHO)[number];

/** A Docker computer as the supervisor shows it, with a screen to look at. */
class FakeDocker extends FakeSandboxProvider {
  boot: string | undefined;
  starting: (() => Promise<unknown>) | undefined;
  override async provision(...args: Parameters<FakeSandboxProvider["provision"]>) {
    const computer = await super.provision(...args);
    const meanwhile = this.starting;
    this.starting = undefined;
    await meanwhile?.();
    return { ...computer, kind: "docker" } as ComputerRef;
  }
  async pageBrowser(_computer: ComputerRef, command: PageBrowserCommand) {
    if (command.command === "freefall_boot") {
      this.boot ??= randomUUID();
      return { ok: true, boot: this.boot };
    }
    if (command.command === "freefall_stop") this.boot = undefined;
    return { ok: true, stopped: true };
  }
}

describePostgres("Which runs are Pilot runs, on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let dataDir: string;
  let organizationId: string;
  let identity: { userId: string; spaceId: string; botId: string; threadId: string };
  let colleague: string;
  let guest: string;
  const computerId = randomUUID();
  const address = `pilot-runs-${randomUUID()}@secondfire.test`;
  const sandbox = new FakeDocker();
  const secretStore = { load: async (value: string) => value, store: async () => "" };
  /** What the model does in its turn, with a look at the bot's screen as its tool. */
  let turn: (look: () => Promise<unknown>) => Promise<void>;
  const looks: unknown[] = [];
  const runtime = {
    describe: () => ({
      ...new ScriptedAgentRuntime().describe(),
      capabilities: { streaming: true, compaction: false, tools: true, scripted: false },
    }),
    abort: async () => undefined,
    async *run(request: AgentRunRequest) {
      await turn(async () => {
        const result = await request.executeTool!("computer_observe", {}, randomUUID()).catch(
          (error: Error) => ({ error: error.message }),
        );
        const { error } = result as { error?: string };
        looks.push(error ?? (JSON.stringify(result).includes('"image') ? SEEN : result));
      });
      yield { type: "done" as const, text: "Fatto." };
    },
  };
  const realtime = new InMemoryRealtimeFanout();
  const deps = () => ({
    prisma: system,
    sandbox,
    secretStore,
    events: createThreadEvents(system, realtime),
  });
  const actor = () => ({ spaceId: identity.spaceId, userId: identity.userId });
  const off = () => switchPilot(deps(), actor(), { botId: identity.botId, on: false });
  const on = async () => {
    const { receivers } = await readPilotSetting(deps(), actor(), identity.botId);
    const keys = receivers.map(({ key }) => key);
    await switchPilot(deps(), actor(), { botId: identity.botId, on: true, receivers: keys });
  };
  const status = async (id: string) =>
    (await system.run.findUniqueOrThrow({ where: { id } })).status;

  const addPerson = (role: string) =>
    runAsSystem("add someone to the space", async () => {
      const id = randomUUID();
      const email = `${id}@secondfire.test`;
      await system.user.create({ data: { id, name: "Prova", email, emailVerified: true } });
      const at = { id: randomUUID(), organizationId, userId: id, createdAt: new Date() };
      // Joining the organization also adds them to its default Space, this one.
      await system.member.create({ data: { ...at, role } });
      const { id: secretId } = await system.secret.create({
        data: { userId: id, kind: "model", ciphertext: "fake-key" },
      });
      await connect(id, secretId);
      return id;
    });
  const connect = async (userId: string, secretId: string) => {
    const { id: credentialId } = await system.userModelCredential.create({
      data: { userId, provider: "anthropic", label: "anthropic", secretId },
    });
    const model = { provider: "anthropic", modelId: "claude-sonnet-4-5", credentialId };
    await system.userModelRoleChoice.create({
      data: { userId, role: "main", position: 0, ...model },
    });
  };

  /** Work someone asked the bot for, not started yet. */
  const queue = (who: Who) =>
    runAsSystem("queue the work", async () => {
      const { spaceId, botId } = identity;
      const userId = who === "colleague" ? colleague : who === "guest" ? guest : identity.userId;
      const create = async (threadId: string, fields: Partial<Prisma.RunUncheckedCreateInput>) => {
        const scope = { spaceId, userId, botId, threadId };
        const task = await system.task.create({
          data: { ...scope, prompt: "Guarda lo schermo", status: "queued" },
        });
        const run = await system.run.create({
          data: { ...scope, taskId: task.id, trigger: "user", status: "queued", ...fields },
        });
        return run.id;
      };
      const { threadId } = identity;
      if (who === "routine") {
        const routine = await system.routine.create({
          data: { ...identity, name: "Controllo", prompt: "Guarda", crons: [], active: true },
        });
        return create(threadId, { trigger: "routine", routineId: routine.id });
      }
      if (who === "other bot") return create(threadId, { trigger: "bot_message" });
      if (who !== "helper") return create(threadId, {});
      // What asked for the helper began before Pilot, or is over: the helper decides by itself.
      const parent = await create(threadId, { trigger: "created", status: "completed" });
      const { seq } = await system.thread
        .update({ where: { id: threadId }, data: { nextMessageSeq: { increment: 1 } } })
        .then((thread) => ({ seq: thread.nextMessageSeq - 1 }));
      const card = await system.message.create({
        data: { threadId, seq, role: "bot", blocks: [], botId, runId: parent },
      });
      const room = await system.thread.create({
        data: { spaceId, userId, helperBotId: botId, nextMessageSeq: 1 },
      });
      return create(room.id, {
        trigger: BACKGROUND_HELPER_TRIGGER,
        sourceMessageId: card.id,
        delegatedFromRunId: parent,
      });
    });
  const work = async (runId: string) => {
    const executor = createRunExecutor({
      ...deps(),
      realtime,
      jobs: { enqueue: done, enqueueIn: done, cancel: done, cancelIn: done },
      runtime,
      home: new LocalAgentHomeStore(dataDir),
      memory: { read: async () => ({ documents: [] }) },
      memoryProviders: { resolve: async () => null },
      secrets: [],
      dataDir,
    } as unknown as Parameters<typeof createRunExecutor>[0]);
    await runAsSystem("work", () => executor.continueRun(runId, "worker"));
  };

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "pilot-runs-"));
    db = createDb(url!);
    system = asSystem(db.prisma);
    const { userId, spaceId, botId, threadId } = await runAsSystem("pilot runs fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "email", address }),
    );
    identity = { userId, spaceId, botId, threadId };
    ({ organizationId } = await system.space.findUniqueOrThrow({ where: { id: spaceId } }));
    await runAsSystem("pilot runs computer", async () => {
      await system.computer.create({
        data: {
          id: computerId,
          spaceId,
          userId,
          kind: "docker",
          scope: "dedicated",
          scopeKey: `bot:${botId}`,
          homeKey: botId,
        },
      });
      await system.bot.update({ where: { id: botId }, data: { computerId } });
      const { id: secretId } = await system.secret.create({
        data: { userId, kind: "model", ciphertext: "fake-key" },
      });
      await connect(userId, secretId);
    });
    colleague = await addPerson("member");
    guest = await addPerson("guest");
  });
  beforeEach(() => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    looks.length = 0;
    turn = async (look) => void (await look());
  });
  afterEach(async () => {
    await off();
    await runAsSystem("end what is left", async () => {
      await system.run.deleteMany({ where: { botId: identity.botId } });
      await system.routine.deleteMany({ where: { botId: identity.botId } });
    });
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    if (identity) {
      await system.messagingIdentity.deleteMany({ where: { address } });
      await system.organization.deleteMany({ where: { id: identity.spaceId } });
      await system.user.deleteMany({
        where: { id: { in: [identity.userId, colleague, guest].filter(Boolean) } },
      });
    }
    if (db) {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
    await rm(dataDir, { recursive: true, force: true });
  });

  describe.each(WHO)("asked by: %s", (who) => {
    const refused = who === "guest" ? PILOT_GUEST : PILOT_ON_LATER;
    const asPilot = who === "guest" ? refused : SEEN;

    it("Pilot turned on before", async () => {
      await on();
      const runId = await queue(who);
      await work(runId);
      expect(looks).toEqual([asPilot]);
      expect(await status(runId)).toBe("completed");
    });

    it("Pilot turned on while it waits", async () => {
      const runId = await queue(who);
      await on();
      await work(runId);
      expect(looks).toEqual([asPilot]);
      expect(await status(runId)).toBe("completed");
    });

    it("Pilot turned on once it started, before it used the computer", async () => {
      turn = async (look) => {
        await on();
        await look();
      };
      const runId = await queue(who);
      await work(runId);
      expect(looks).toEqual([refused]);
      expect(await status(runId)).toBe("completed");
    });

    it("Pilot turned on once it used the computer", async () => {
      turn = async (look) => {
        await look();
        await on();
        await look();
      };
      const runId = await queue(who);
      await work(runId);
      expect(looks).toEqual([SEEN, refused]);
      expect(await status(runId)).toBe("completed");
    });
  });

  it("shows nothing to a run that was starting the computer as Pilot was turned on", async () => {
    sandbox.starting = on;
    // Only a computer that is off starts.
    await runAsSystem("turn the computer off", () =>
      system.computer.update({ where: { id: computerId }, data: { state: "stopped" } }),
    );
    const runId = await queue("owner");
    await work(runId);
    expect(looks).toEqual([PILOT_ON_LATER]);
    expect(await status(runId)).toBe("completed");
  });

  it("keeps the computer from a Pilot run once Pilot went off, whatever in it asks", async () => {
    await on();
    const runId = await queue("owner");
    const opened: unknown[] = [];
    turn = async (look) => {
      const run = { ...identity, id: runId };
      const open = () =>
        openForRun(deps(), run, { get: async () => SEEN }).catch((error: Error) => error.message);
      opened.push(await open());
      await system.$executeRaw`DELETE FROM secondfire_pilot_bots WHERE bot_id = ${identity.botId}`;
      opened.push(await open());
      // On a shared computer a bot may otherwise look with Pilot on or off.
      await system.computer.update({ where: { id: computerId }, data: { scope: "team" } });
      await look();
    };
    try {
      await work(runId);
    } finally {
      await system.computer.update({ where: { id: computerId }, data: { scope: "dedicated" } });
    }
    expect(opened).toEqual([SEEN, PILOT_OFF]);
    expect(looks).toEqual([PILOT_OFF]);
  });

  it("holds the helper of a Pilot run where the installation stopped offering Pilot", async () => {
    await on();
    const helper = await queue("helper");
    const { delegatedFromRunId } = await system.run.findUniqueOrThrow({ where: { id: helper } });
    await freefallAccess.markPilotRuns(system, Prisma.sql`r.id = ${delegatedFromRunId}`);
    vi.stubEnv("SECONDFIRE_PILOT", "0");
    await work(helper);
    expect(looks).toEqual([]);
    expect(await system.run.findUniqueOrThrow({ where: { id: helper } })).toMatchObject(HELD);
    vi.stubEnv("SECONDFIRE_PILOT", "1");
  });

  it("leaves a guest's queued work as it was once Pilot is turned off, and ends the rest", async () => {
    await on();
    const waiting = new Map<Who, string>();
    for (const who of WHO) waiting.set(who, await queue(who));
    await off();
    for (const [who, id] of waiting)
      expect([who, await status(id)]).toEqual([who, who === "guest" ? "queued" : "cancelled"]);
    await work(waiting.get("guest")!);
    expect(looks).toEqual([SEEN]);
  });

  it("ends what waits on the bots of a member who becomes a guest, never with the normal tools", async () => {
    const own = (userId: string) =>
      runAsSystem("give the bot to someone else", async () => {
        await system.bot.update({ where: { id: identity.botId }, data: { userId } });
        await system.computer.update({ where: { id: computerId }, data: { userId } });
      });
    const change = { organizationId, userId: identity.userId, memberUserId: colleague };
    await own(colleague);
    try {
      const { botId } = identity;
      const { receivers } = await readPilotSetting(deps(), actor(), botId);
      const keys = receivers.map(({ key }) => key);
      await switchPilot(deps(), actor(), { botId, on: true, receivers: keys });
      const [theirs, first, waits, normal] = [
        await queue("colleague"),
        await queue("owner"),
        await queue("routine"),
        await queue("guest"),
      ];
      await runAsSystem("become a guest", () => revokeOrganizationMember(system, change));
      // One starts before the rest is stopped.
      await work(first);
      expect(looks).toEqual([]);
      expect(await system.run.findUniqueOrThrow({ where: { id: first } })).toMatchObject(HELD);
      await stopGuestPilot(deps(), change);
      expect([await status(theirs), await status(waits)]).toEqual(["cancelled", "cancelled"]);
      expect(await status(normal)).toBe("queued");
      // Work queued since is ordinary: Pilot is off.
      const later = await queue("owner");
      await stopGuestPilot(deps(), change);
      expect(await status(later)).toBe("queued");
    } finally {
      await own(identity.userId);
      await system.member.updateMany({
        where: { organizationId, userId: colleague },
        data: { role: "member" },
      });
    }
  });
});
