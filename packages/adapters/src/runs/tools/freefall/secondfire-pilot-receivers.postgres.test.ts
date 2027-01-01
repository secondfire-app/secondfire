import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentRunRequest, SandboxProvider } from "@secondfire/adapter-kit";
import { PILOT_HELD_RUN_ERROR } from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  provisionMessagingIdentity,
  runAsSystem,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRealtimeFanout } from "../../../notifications/realtime.js";
import { FakeSandboxProvider } from "../../../providers/computer/fake/fake-sandbox.js";
import {
  pauseRoutineAfterRepeatedFailures,
  ROUTINE_FAILURE_PAUSE_AFTER,
} from "../../../routines/routine-failure-pause.js";
import { ScriptedAgentRuntime } from "../../../runtime/scripted-runtime.js";
import { LocalAgentHomeStore } from "../../../storage/home.js";
import { createRunExecutor } from "../../executor/executor.js";
import { readPilotChat, readPilotSetting } from "./pilot-receivers.js";
import { switchPilot } from "./pilot-switch.js";

const url = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE === "1" && url ? describe : describe.skip;

describePostgres("Who receives a Pilot bot's screen, on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let dataDir: string;
  let identity: { userId: string; spaceId: string; botId: string; threadId: string };
  const address = `pilot-receivers-${randomUUID()}@secondfire.test`;
  const sandbox = new FakeSandboxProvider() as unknown as SandboxProvider;
  const secretStore = { load: async (value: string) => value, store: async () => "" };
  /** The provider each model call reached, and the backups it could have moved to. */
  const calls: Array<{ provider: string; backups: string[] }> = [];
  const runtime = {
    describe: () => ({
      ...new ScriptedAgentRuntime().describe(),
      capabilities: { streaming: true, compaction: false, tools: true, scripted: false },
    }),
    abort: async () => undefined,
    async *run(request: AgentRunRequest) {
      calls.push({
        provider: request.model.provider,
        backups: (request.fallbackModels ?? []).map((model) => model.provider),
      });
      yield { type: "done" as const, text: "Fatto." };
    },
  };

  const notifications: unknown[] = [];

  const deps = () => ({
    prisma: system,
    sandbox,
    secretStore,
    events: createThreadEvents(system, new InMemoryRealtimeFanout()),
  });
  const actor = () => ({ spaceId: identity.spaceId, userId: identity.userId });
  const setting = () => readPilotSetting(deps(), actor(), identity.botId);
  const chat = (who = actor()) =>
    readPilotChat(deps(), who, { threadId: identity.threadId, botIds: [identity.botId] });
  const set = (on: boolean, receivers?: string[]) =>
    switchPilot(deps(), actor(), { botId: identity.botId, on, receivers });
  const accept = async () =>
    set(
      true,
      (await setting()).receivers.map(({ key }) => key),
    );
  const names = (receivers: Array<{ name: string; backup: boolean }>) =>
    receivers.map(({ name, backup }) => (backup ? `${name} (backup)` : name));

  const connect = (provider: string, secret: string, userId = identity.userId) =>
    runAsSystem("connect a model provider", async () => {
      const { id: secretId } = await system.secret.create({
        data: { userId, kind: "model", ciphertext: secret },
      });
      const label = `${provider} connection`;
      const { id } = await system.userModelCredential.create({
        data: { userId, provider, label, secretId },
      });
      return id;
    });
  const choose = (
    role: string,
    choices: Array<{ provider: string; modelId: string; credentialId: string }>,
    userId = identity.userId,
  ) =>
    runAsSystem("choose models", async () => {
      await system.userModelRoleChoice.deleteMany({ where: { userId, role } });
      await system.userModelRoleChoice.createMany({
        data: choices.map((choice, position) => ({ userId, role, position, ...choice })),
      });
    });
  const reply = async (
    userId = identity.userId,
    { threadId = identity.threadId, ...fields }: Partial<Prisma.RunUncheckedCreateInput> = {},
    prisma = system,
  ) => {
    const { spaceId, botId } = identity;
    const scope = { spaceId, userId, botId, threadId };
    const run = await system.run.create({
      data: { ...scope, prompt: "Apri il sito", trigger: "user", status: "queued", ...fields },
    });
    const executor = createRunExecutor({
      ...deps(),
      prisma,
      realtime: new InMemoryRealtimeFanout(),
      jobs: { enqueue: vi.fn(), enqueueIn: vi.fn(), cancel: vi.fn(), cancelIn: vi.fn() },
      runtime,
      home: new LocalAgentHomeStore(dataDir),
      memory: { read: async () => ({ documents: [] }) },
      memoryProviders: { resolve: async () => null },
      secrets: [],
      dataDir,
      notifications: { send: async (message: unknown) => void notifications.push(message) },
    } as unknown as Parameters<typeof createRunExecutor>[0]);
    await runAsSystem("run the reply", () => executor.continueRun(run.id, "worker"));
    return system.run.findUniqueOrThrow({ where: { id: run.id } });
  };

  const anthropic = (credentialId: string) => ({
    provider: "anthropic",
    modelId: "claude-sonnet-4-5",
    credentialId,
  });
  const openrouter = (credentialId: string) => ({
    provider: "openrouter",
    modelId: "openai/gpt-4o",
    credentialId,
  });
  const custom = (credentialId: string) => ({
    provider: "openai-compatible",
    modelId: "studio-1",
    credentialId,
  });
  const server = (host: string) =>
    JSON.stringify({
      kind: "openai_compatible",
      baseUrl: `https://${host}/v1`,
      apiKey: "fake",
      enabledModelIds: ["studio-1"],
      visionModelIds: ["studio-1"],
    });

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "pilot-receivers-"));
    db = createDb(url!);
    system = asSystem(db.prisma);
    const { userId, spaceId, botId, threadId } = await runAsSystem("pilot receivers fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "email", address }),
    );
    identity = { userId, spaceId, botId, threadId };
    const computerId = randomUUID();
    await runAsSystem("pilot receivers computer", async () => {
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
    });
  });
  beforeEach(async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    // The picker is on unless turned off, and then a direct chat does not take a backup.
    await system.user.update({
      where: { id: identity.userId },
      data: { composerModelPicker: false },
    });
    calls.length = 0;
    notifications.length = 0;
  });
  afterEach(async () => {
    await set(false);
    await runAsSystem("end what is left and disconnect the models", async () => {
      await system.run.deleteMany({ where: { botId: identity.botId } });
      await system.routine.deleteMany({ where: { botId: identity.botId } });
      await system.userModelRoleChoice.deleteMany({ where: { userId: identity.userId } });
      await system.userModelCredential.deleteMany({ where: { userId: identity.userId } });
    });
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    if (identity) {
      await system.messagingIdentity.deleteMany({ where: { address } });
      await system.organization.deleteMany({ where: { id: identity.spaceId } });
      await system.user.deleteMany({ where: { id: identity.userId } });
    }
    if (db) {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
    await rm(dataDir, { recursive: true, force: true });
  });

  it("names the saved provider, its backups and the model for screen work, as people know them", async () => {
    const subscription = JSON.stringify({ kind: "oauth", reconnectRequired: true });
    await choose("main", [
      anthropic(await connect("anthropic", subscription)),
      openrouter(await connect("openrouter", "fake-key")),
    ]);
    await choose("computer", [
      custom(await connect("openai-compatible", server("models.example"))),
    ]);
    const { receivers } = await setting();
    expect(names(receivers)).toEqual([
      "Claude subscription",
      "models.example",
      "OpenRouter (backup)",
    ]);
    // The bot's own model takes the place of the main one, on the connection that serves it.
    const id = await connect("openai-compatible", server("other.example"));
    await runAsSystem("give the bot its own model", () =>
      system.bot.update({
        where: { id: identity.botId },
        data: {
          modelProvider: "openai-compatible",
          modelId: "studio-1",
          modelCredentialId: id,
        },
      }),
    );
    try {
      expect(names((await setting()).receivers)[0]).toBe("other.example");
    } finally {
      await runAsSystem("back to the main model", () =>
        system.bot.update({
          where: { id: identity.botId },
          data: { modelProvider: null, modelId: null, modelCredentialId: null },
        }),
      );
    }
  });

  it("names the model and its backups from one read, as a run takes them", async () => {
    const claude = anthropic(await connect("anthropic", "fake-key"));
    const other = openrouter(await connect("openrouter", "fake-key"));
    await choose("main", [claude, other]);
    // The person swaps the two right after the main model was read.
    let swapped = false;
    const roles = {
      findMany: async (args: Prisma.UserModelRoleChoiceFindManyArgs) => {
        const rows = await system.userModelRoleChoice.findMany(args);
        if (!swapped && args.where?.role === "main") {
          swapped = true;
          await choose("main", [other, claude]);
        }
        return rows;
      },
    };
    const prisma = new Proxy(system, {
      get: (target, key) => (key === "userModelRoleChoice" ? roles : Reflect.get(target, key)),
    });
    const { receivers } = await readPilotSetting({ ...deps(), prisma }, actor(), identity.botId);
    expect(swapped).toBe(true);
    expect(names(receivers)).toEqual(["Anthropic", "OpenRouter (backup)"]);
  });

  it("turns on only for the receivers the person was shown", async () => {
    const main = anthropic(await connect("anthropic", "fake-key"));
    await choose("main", [main]);
    const shown = (await setting()).receivers.map(({ key }) => key);
    // A backup saved meanwhile was never on the notice.
    await choose("main", [main, openrouter(await connect("openrouter", "fake-key"))]);
    await expect(set(true, shown)).rejects.toThrow("Read the notice again");
    await expect(set(true)).rejects.toThrow("Read the notice again");
    expect(await setting()).toMatchObject({ on: false });
    expect((await accept()).receivers.every(({ told }) => told)).toBe(true);
    expect((await chat()).untold).toEqual([]);
  });

  it("sends nothing to a new provider until the person accepts it", async () => {
    await choose("main", [anthropic(await connect("anthropic", "fake-key"))]);
    await accept();
    expect(await reply()).toMatchObject({ status: "completed" });
    expect(calls).toEqual([{ provider: "anthropic", backups: [] }]);
    calls.length = 0;
    const next = openrouter(await connect("openrouter", "fake-key"));
    await choose("main", [next]);
    // The chat says it before any task runs.
    expect((await chat()).untold).toMatchObject([
      { manager: true, receivers: [{ name: "OpenRouter", told: false }] },
    ]);
    expect(await reply()).toMatchObject({ status: "failed", error: PILOT_HELD_RUN_ERROR });
    expect(calls).toEqual([]);
    await accept();
    expect((await chat()).untold).toEqual([]);
    expect(await reply()).toMatchObject({ status: "completed" });
    expect(calls).toEqual([{ provider: "openrouter", backups: [] }]);
  });

  it("asks again when the same ChatGPT account moves to its app access", async () => {
    vi.stubEnv("SECONDFIRE_MODEL_SIGN_IN_HOST_ID", "11111111-2222-4333-8444-555555555555");
    const signedIn = {
      type: "oauth",
      access: "access-fake",
      refresh: "refresh-fake",
      expires: Date.now() + 3_600_000,
      accountId: "account-fake",
    };
    const saved = (credential: object) => JSON.stringify({ kind: "oauth", credential });
    const current = await connect("openai-codex", saved(signedIn));
    const scopes = ["chatgpt.tokens.use.direct"];
    const plan = await connect(
      "openai-chatgpt",
      saved({ ...signedIn, clientId: "app-fake", scopes }),
    );
    const modelId = "gpt-6.2-sol";
    await choose("main", [{ provider: "openai-codex", modelId, credentialId: current }]);
    await accept();
    expect(await reply()).toMatchObject({ status: "completed" });
    calls.length = 0;
    await choose("main", [{ provider: "openai-chatgpt", modelId, credentialId: plan }]);
    expect(names((await setting()).receivers)).toEqual(["ChatGPT subscription (app access)"]);
    expect(await reply()).toMatchObject({ status: "failed", error: PILOT_HELD_RUN_ERROR });
    expect(calls).toEqual([]);
    await accept();
    expect(await reply()).toMatchObject({ status: "completed" });
    expect(calls).toEqual([{ provider: "openai-chatgpt", backups: [] }]);
  });

  it("leaves out a new backup until the person accepts it", async () => {
    const main = anthropic(await connect("anthropic", "fake-key"));
    await choose("main", [main]);
    await accept();
    await choose("main", [main, openrouter(await connect("openrouter", "fake-key"))]);
    expect(await reply()).toMatchObject({ status: "completed" });
    expect((await chat()).untold).toMatchObject([
      { receivers: [{ told: true }, { name: "OpenRouter", backup: true, told: false }] },
    ]);
    // The notice names only who is new: the others were accepted before.
    const { receivers } = await setting();
    await set(
      true,
      receivers.filter(({ told }) => !told).map(({ key }) => key),
    );
    expect(await reply()).toMatchObject({ status: "completed" });
    expect(calls).toEqual([
      { provider: "anthropic", backups: [] },
      { provider: "anthropic", backups: ["openrouter"] },
    ]);
  });

  /** A colleague whose own model is a provider nobody accepted yet. */
  const addColleague = async (role = "member") => {
    const { organizationId } = await system.space.findUniqueOrThrow({
      where: { id: identity.spaceId },
    });
    const id = randomUUID();
    await runAsSystem("add a colleague", async () => {
      await system.user.create({
        data: { id, name: "Prova", email: `${id}@secondfire.test`, emailVerified: true },
      });
      const at = { id: randomUUID(), organizationId, userId: id, createdAt: new Date() };
      await system.member.create({ data: { ...at, role } });
    });
    await choose("main", [openrouter(await connect("openrouter", "fake-key", id))], id);
    return id;
  };
  const newcomers = async () =>
    (await setting()).receivers.filter(({ told }) => !told).map(({ name }) => name);
  const addRoutine = (userId: string, fields: Partial<Prisma.RoutineUncheckedCreateInput> = {}) =>
    system.routine.create({
      data: {
        ...identity,
        userId,
        name: "Controllo",
        prompt: "Guarda",
        crons: ["0 9 * * *"],
        active: true,
        ...fields,
      },
    });

  it("holds a colleague's own model until whoever manages the bot accepts it", async () => {
    await choose("main", [anthropic(await connect("anthropic", "fake-key"))]);
    await accept();
    const colleague = await addColleague();
    expect((await chat({ spaceId: identity.spaceId, userId: colleague })).untold).toMatchObject([
      { manager: false, receivers: [{ name: "OpenRouter", told: false }] },
    ]);
    expect((await chat()).untold).toEqual([]);
    expect(await reply(colleague)).toMatchObject({
      status: "failed",
      error: PILOT_HELD_RUN_ERROR,
    });
    expect(calls).toEqual([]);
    // The manager now finds it in the chat and in the bot's settings.
    expect((await chat()).untold).toMatchObject([
      { manager: true, receivers: [{ told: true }, { name: "OpenRouter", told: false }] },
    ]);
    await accept();
    expect(await reply(colleague)).toMatchObject({ status: "completed" });
    expect(calls).toEqual([{ provider: "openrouter", backups: [] }]);
  });

  it("keeps asking for everyone still waiting, until a yes or until nobody uses the provider", async () => {
    const main = anthropic(await connect("anthropic", "fake-key"));
    await choose("main", [main]);
    await accept();
    const colleague = await addColleague();
    expect(await newcomers()).toEqual([]);
    expect(await reply(colleague)).toMatchObject({ error: PILOT_HELD_RUN_ERROR });
    // Someone else's task goes through meanwhile.
    expect(await reply()).toMatchObject({ status: "completed" });
    expect(await newcomers()).toEqual(["OpenRouter"]);
    expect((await chat()).untold).toMatchObject([{ manager: true }]);
    // The colleague moves to an accepted provider, and nothing waits any more.
    await choose("main", [anthropic(await connect("anthropic", "fake-key", colleague))], colleague);
    expect(await newcomers()).toEqual([]);
    expect((await chat()).untold).toEqual([]);
  });

  it("keeps asking for a helper held on the model it was given until its chat goes on without it", async () => {
    await choose("main", [anthropic(await connect("anthropic", "fake-key"))]);
    await accept();
    await connect("openrouter", "fake-key");
    const given = { modelProvider: "openrouter", modelId: "openai/gpt-4o", modelPinned: true };
    const room = await system.thread.create({
      data: { ...actor(), helperBotId: identity.botId, nextMessageSeq: 1 },
    });
    expect(await reply(identity.userId, { ...given, threadId: room.id })).toMatchObject({
      error: PILOT_HELD_RUN_ERROR,
    });
    expect(await reply()).toMatchObject({ status: "completed" });
    expect(await newcomers()).toEqual(["OpenRouter"]);
    expect(await reply(identity.userId, { threadId: room.id })).toMatchObject({
      status: "completed",
    });
    expect(await newcomers()).toEqual([]);
  });

  it("counts routines that follow the bot's model and those on pause, before any runs", async () => {
    await choose("main", [anthropic(await connect("anthropic", "fake-key"))]);
    await accept();
    const colleague = await addColleague();
    const follows = await addRoutine(colleague);
    expect(await newcomers()).toEqual(["OpenRouter"]);
    await system.routine.update({ where: { id: follows.id }, data: { active: false } });
    expect(await newcomers()).toEqual(["OpenRouter"]);
    await system.routine.delete({ where: { id: follows.id } });
    expect(await newcomers()).toEqual([]);
    await connect("openrouter", "fake-key");
    const own = { active: false, modelProvider: "openrouter", modelId: "openai/gpt-4o" };
    await addRoutine(identity.userId, own);
    expect(await newcomers()).toEqual(["OpenRouter"]);
  });

  it("says nothing of others' providers to a colleague, and nothing to a guest", async () => {
    await choose("main", [anthropic(await connect("anthropic", "fake-key"))]);
    await accept();
    const guest = await addColleague("guest");
    const colleague = await addColleague();
    await choose("main", [anthropic(await connect("anthropic", "fake-key", colleague))], colleague);
    await addRoutine(await addColleague());
    const as = (userId: string) => chat({ spaceId: identity.spaceId, userId });
    expect((await chat()).untold).toMatchObject([{ manager: true }]);
    expect((await as(colleague)).untold).toEqual([]);
    expect((await as(guest)).untold).toEqual([]);
  });

  it("never pauses a routine for waiting on a yes, and goes on at its next time after it", async () => {
    await choose("main", [anthropic(await connect("anthropic", "fake-key"))]);
    await accept();
    const nextRunAt = new Date(Date.now() + 60 * 60_000);
    const { id } = await addRoutine(identity.userId, { nextRunAt });
    const tick = () => reply(identity.userId, { trigger: "routine", routineId: id });
    const routine = () => system.routine.findUniqueOrThrow({ where: { id } });
    await choose("main", [openrouter(await connect("openrouter", "fake-key"))]);
    for (let time = 0; time <= ROUTINE_FAILURE_PAUSE_AFTER; time += 1)
      expect(await tick()).toMatchObject({ status: "failed", error: PILOT_HELD_RUN_ERROR });
    // Nor when a real failure makes it look at its last runs.
    const { spaceId, userId, botId } = identity;
    await pauseRoutineAfterRepeatedFailures(deps(), { spaceId, userId, botId, routineId: id });
    expect(await routine()).toMatchObject({ active: true, failurePaused: false, nextRunAt });
    // Said once, not at every tick.
    expect(notifications).toHaveLength(1);
    const before = await system.run.count({ where: { routineId: id } });
    await accept();
    expect(await system.run.count({ where: { routineId: id } })).toBe(before);
    expect(await routine()).toMatchObject({ active: true, nextRunAt });
    expect(await tick()).toMatchObject({ status: "completed" });
  });

  it("asks again when the installation's own server moves", async () => {
    let address = "installation.example";
    const settings = async () => ({
      id: "default",
      deploymentModelProvider: "openai-compatible",
      deploymentModelId: "studio-1",
      deploymentModelCredentialCipher: server(address),
    });
    // The settings row belongs to the whole installation, so only this test sees these.
    const prisma = new Proxy(system, {
      get: (target, key) =>
        key === "deploymentSettings"
          ? { findUnique: settings, findFirst: settings }
          : Reflect.get(target, key),
    });
    const shown = async () =>
      (await readPilotSetting({ ...deps(), prisma }, actor(), identity.botId)).receivers;
    const before = await shown();
    expect(names(before)).toEqual(["installation.example"]);
    const receivers = before.map(({ key }) => key);
    await switchPilot({ ...deps(), prisma }, actor(), {
      botId: identity.botId,
      on: true,
      receivers,
    });
    expect(await reply(undefined, {}, prisma)).toMatchObject({ status: "completed" });
    address = "elsewhere.example";
    expect(await reply(undefined, {}, prisma)).toMatchObject({ error: PILOT_HELD_RUN_ERROR });
    expect(await shown()).toMatchObject([{ name: "elsewhere.example", told: false }]);
    expect(calls).toHaveLength(1);
  });
});
