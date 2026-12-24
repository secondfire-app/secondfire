import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentRunRequest, SandboxProvider } from "@rakazo/adapter-kit";
import { PILOT_HELD_RUN_ERROR } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  provisionMessagingIdentity,
  runAsSystem,
} from "@rakazo/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRealtimeFanout } from "../../../notifications/realtime.js";
import { FakeSandboxProvider } from "../../../providers/computer/fake/fake-sandbox.js";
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
  const address = `pilot-receivers-${randomUUID()}@rakazo.test`;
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
  const reply = async (userId = identity.userId) => {
    const { spaceId, botId, threadId } = identity;
    const scope = { spaceId, userId, botId, threadId };
    const task = await system.task.create({
      data: { ...scope, prompt: "Apri il sito", status: "queued" },
    });
    const run = await system.run.create({
      data: { ...scope, taskId: task.id, trigger: "user", status: "queued" },
    });
    const executor = createRunExecutor({
      ...deps(),
      realtime: new InMemoryRealtimeFanout(),
      jobs: { enqueue: vi.fn(), enqueueIn: vi.fn(), cancel: vi.fn(), cancelIn: vi.fn() },
      runtime,
      home: new LocalAgentHomeStore(dataDir),
      memory: { read: async () => ({ documents: [] }) },
      memoryProviders: { resolve: async () => null },
      secrets: [],
      dataDir,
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
  beforeEach(() => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    calls.length = 0;
  });
  afterEach(async () => {
    await set(false);
    await runAsSystem("disconnect the models", async () => {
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

  it("holds a colleague's own model until whoever manages the bot accepts it", async () => {
    await choose("main", [anthropic(await connect("anthropic", "fake-key"))]);
    await accept();
    const { organizationId } = await system.space.findUniqueOrThrow({
      where: { id: identity.spaceId },
    });
    const colleague = randomUUID();
    await runAsSystem("add a colleague", async () => {
      await system.user.create({
        data: {
          id: colleague,
          name: "Prova",
          email: `${colleague}@rakazo.test`,
          emailVerified: true,
        },
      });
      const at = { id: randomUUID(), organizationId, userId: colleague, createdAt: new Date() };
      await system.member.create({ data: { ...at, role: "member" } });
    });
    const id = await connect("openrouter", "fake-key", colleague);
    await choose("main", [openrouter(id)], colleague);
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
});
