import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AdapterContext,
  AgentRunModel,
  AgentRunRequest,
  AgentRuntime,
  SandboxProvider,
} from "@secondfire/adapter-kit";
import { createStreamingRedactor, PILOT_HELD_RUN_ERROR } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import type { Prisma, PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  provisionMessagingIdentity,
  runAsSystem,
} from "@secondfire/db";
import { guardedPilotRuntime } from "@secondfire/secondfire/runtime";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRealtimeFanout } from "../../../notifications/realtime.js";
import { FakeSandboxProvider } from "../../../providers/computer/fake/fake-sandbox.js";
import { PiAgentRuntime } from "../../../runtime/pi/pi-runtime.js";
import { ScriptedAgentRuntime } from "../../../runtime/scripted-runtime.js";
import { LocalAgentHomeStore } from "../../../storage/home.js";
import type { RunContext } from "../../assembly/run-context.js";
import { createRunExecutor } from "../../executor/executor.js";
import { stopThreadRuns } from "../../lifecycle/thread-stop.js";
import { onlyAcceptedModels } from "./pilot-models.js";
import { readPilotChat, readPilotSetting } from "./pilot-receivers.js";
import { switchPilot } from "./pilot-switch.js";
import { freefallModel } from "./planner.js";
import { runScreen } from "./screen.js";

const url = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE === "1" && url ? describe : describe.skip;

const PIXELS = Buffer.from("invented screen pixels").toString("base64");
const MODEL = "studio-1";
type Lent = NonNullable<Awaited<ReturnType<typeof freefallModel>>>;

/** A model server that keeps what it was sent. */
async function modelServer(
  answer: (response: ServerResponse) => void = (response) => {
    const content = JSON.stringify({ answers: [{ name: "risk", score: 0 }] });
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const choice of [
      { delta: { content }, finish_reason: null },
      { delta: {}, finish_reason: "stop" },
    ])
      response.write(
        `data: ${JSON.stringify({ id: "1", choices: [{ index: 0, ...choice }] })}\n\n`,
      );
    response.end("data: [DONE]\n\n");
  },
) {
  const received: string[] = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const part of request) text += part;
    received.push(text);
    answer(response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const close = () => {
    server.closeAllConnections();
    server.close();
  };
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, received, close };
}

/** The check Freefall sends before a click, with the picture it is about. */
const check = async (lent: Lent) => {
  const response = await fetch(`${lent.endpoint}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${lent.token}` },
    body: JSON.stringify({
      model: lent.model,
      stream: true,
      max_tokens: 600,
      messages: [
        { role: "system", content: "Evaluate each question" },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${PIXELS}` } },
            {
              type: "text",
              text: JSON.stringify({
                text: "Proposed action: click 40 20",
                questions: [{ name: "risk", type: "score", levels: 5 }],
              }),
            },
          ],
        },
      ],
    }),
  });
  return response.text();
};

describePostgres("The models of a Pilot run and Freefall's bridge to them, on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let dataDir: string;
  let identity: { userId: string; spaceId: string; botId: string; threadId: string };
  let guest: string;
  const servers: Array<Awaited<ReturnType<typeof modelServer>>> = [];
  const address = `pilot-bridge-${randomUUID()}@secondfire.test`;
  const sandbox = new FakeSandboxProvider() as unknown as SandboxProvider;
  const secretStore = { load: async (value: string) => value, store: async () => "" };
  const realtime = new InMemoryRealtimeFanout();
  /** What the bot's model does in its turn. */
  let turn: (request: AgentRunRequest, context: AdapterContext) => Promise<void>;
  let turnError: unknown;
  const notifications: unknown[] = [];
  const runtime: AgentRuntime = {
    describe: () => ({
      ...new ScriptedAgentRuntime().describe(),
      capabilities: { streaming: true, compaction: false, tools: true, scripted: false },
    }),
    abort: async () => undefined,
    async *run(request: AgentRunRequest, context: AdapterContext) {
      await turn(request, context).catch((error: unknown) => {
        turnError = error;
      });
      yield { type: "done" as const, text: "Fatto." };
    },
  };

  /** The queries whose text matches fail, as on a broken read. */
  let unreadable: RegExp | undefined;
  const reads: PrismaClient["$queryRaw"] = (query, ...values) => {
    const text = "strings" in query ? query.strings.join("?") : query.join("?");
    if (unreadable?.test(text)) return Promise.reject(new Error("broken read")) as never;
    return system.$queryRaw(query, ...values);
  };
  /** Happens once, after the run started and before its models are checked. */
  let starting: (() => Promise<unknown>) | undefined;

  const deps = () => ({
    prisma: new Proxy(system, {
      get: (target, key) => (key === "$queryRaw" ? reads : Reflect.get(target, key)),
    }),
    sandbox,
    secretStore,
    events: createThreadEvents(system, realtime),
    mcpAllowPrivateEndpoint: true,
  });
  const actor = () => ({ spaceId: identity.spaceId, userId: identity.userId });
  /** Pilot goes off as another process turns it off, before this one hears that its run ended. */
  const withdraw = () =>
    system.$executeRaw`DELETE FROM secondfire_pilot_bots WHERE bot_id = ${identity.botId}`;
  const role = (value: string) =>
    runAsSystem("change someone's role", () =>
      system.member.updateMany({ where: { userId: guest }, data: { role: value } }),
    );
  const off = () => switchPilot(deps(), actor(), { botId: identity.botId, on: false });
  const on = async () => {
    const { receivers } = await readPilotSetting(deps(), actor(), identity.botId);
    const keys = receivers.map(({ key }) => key);
    await switchPilot(deps(), actor(), { botId: identity.botId, on: true, receivers: keys });
  };
  const serve = async (answer?: (response: ServerResponse) => void) => {
    const server = await modelServer(answer);
    servers.push(server);
    return server;
  };
  const secretFor = (baseUrl: string) =>
    JSON.stringify({
      kind: "openai_compatible",
      baseUrl,
      apiKey: "fake",
      enabledModelIds: [MODEL],
      visionModelIds: [MODEL],
    });
  /** Connects these servers in order: the main model, then its backups. */
  const choose = (urls: string[], userId = identity.userId) =>
    runAsSystem("choose models", async () => {
      const connections = [];
      for (const [position, baseUrl] of urls.entries()) {
        const { id: secretId } = await system.secret.create({
          data: { userId, kind: "model", ciphertext: secretFor(baseUrl) },
        });
        const provider = "openai-compatible";
        const { id: credentialId } = await system.userModelCredential.create({
          data: { userId, provider, label: `server ${position}`, secretId },
        });
        await system.userModelRoleChoice.create({
          data: { userId, role: "main", position, provider, modelId: MODEL, credentialId },
        });
        connections.push({ credentialId, secretId });
      }
      return connections;
    });
  /** The person points the same connection at another server. */
  const move = ({ secretId }: { secretId: string }, { url }: { url: string }) =>
    runAsSystem("move a connection", () =>
      system.secret.update({ where: { id: secretId }, data: { ciphertext: secretFor(url) } }),
    );
  /** The real conversation, in a chat that already holds a picture of the screen. */
  const conversation = (): AgentRuntime => {
    const pi = new PiAgentRuntime();
    const currentTurnImages: AgentRunRequest["currentTurnImages"] = [
      { name: "screen.jpg", mimeType: "image/jpeg", data: Buffer.from(PIXELS, "base64") },
    ];
    return {
      describe: () => pi.describe(),
      abort: (runId) => pi.abort(runId),
      run: (request, context) => pi.run({ ...request, currentTurnImages }, context),
    };
  };
  /** A model whose service turns the request down, once `before` is done. */
  const refusing = (before?: () => Promise<unknown>) =>
    serve(async (response) => {
      await before?.();
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "Invalid API key" } }));
    });
  /** The bot works on a request while `during` happens; the run as it ended. */
  const reply = async (
    work: typeof turn | AgentRuntime,
    userId = identity.userId,
    during?: () => Promise<void>,
    fields: Partial<Prisma.RunUncheckedCreateInput> = {},
  ) => {
    if (typeof work === "function") turn = work;
    const { spaceId, botId, threadId } = identity;
    const scope = { spaceId, userId, botId, threadId };
    const run = await system.run.create({
      data: { ...scope, prompt: "Apri il sito", trigger: "user", status: "queued", ...fields },
    });
    const executor = createRunExecutor({
      ...deps(),
      realtime,
      jobs: { enqueue: vi.fn(), enqueueIn: vi.fn(), cancel: vi.fn(), cancelIn: vi.fn() },
      runtime: typeof work === "function" ? runtime : work,
      home: new LocalAgentHomeStore(dataDir),
      memory: { read: async () => ({ documents: [] }) },
      memoryProviders: {
        resolve: async () => {
          const now = starting;
          starting = undefined;
          await now?.();
          return null;
        },
      },
      secrets: [],
      dataDir,
      notifications: { send: async (message: unknown) => void notifications.push(message) },
    } as unknown as Parameters<typeof createRunExecutor>[0]);
    const running = runAsSystem("run the reply", () => executor.continueRun(run.id, "worker"));
    await Promise.all([running, during?.()]);
    if (turnError) throw turnError;
    return system.run.findUniqueOrThrow({ where: { id: run.id } });
  };

  /** Runs `work` where a tool call would, in a turn driven by `model`. */
  async function drivenBy(
    model: AgentRunModel,
    request: AgentRunRequest,
    context: AdapterContext,
    work: (ctx: RunContext) => Promise<void>,
  ) {
    const secrets: string[] = [];
    const ctx = {
      deps: deps(),
      runId: request.runId,
      run: {
        id: request.runId,
        spaceId: context.spaceId,
        userId: context.userId,
        botId: request.botId,
      },
      context,
      secrets,
      state: { reply: { pendingProgress: "", redactor: createStreamingRedactor(secrets) } },
    } as unknown as RunContext;
    const guarded = guardedPilotRuntime(
      {
        ...runtime,
        async *run() {
          await work(ctx);
          yield { type: "done", text: "" };
        },
      },
      async () => false,
      { enabled: true },
    );
    for await (const _ of guarded.run({ ...request, model }, context));
  }

  /**
   * One screen session: Freefall looks, then before each click asks for a check with the picture.
   * It clicks even when a check fails, as the original engine may. `between` comes before the
   * second check. The clicks that reached the computer.
   */
  async function session(ctx: RunContext, between?: () => Promise<void>) {
    const clicks: unknown[] = [];
    ctx.deps.sandbox = {
      pageBrowser: async (_computer: unknown, command: { screen: { gesture?: unknown } }) => {
        const { gesture } = command.screen;
        if (gesture) clicks.push(gesture);
        return {
          ok: true,
          verified: true,
          completed: 0,
          ...(!gesture && { navigationFrames: ["image", "0"] }),
        };
      },
    } as unknown as SandboxProvider;
    async function* lines(lent: Lent) {
      const click = { status: "gesture", revision: 0, gesture: { kind: "click", x: 40, y: 20 } };
      yield JSON.stringify({ status: "capture" });
      await check(lent).catch(() => {});
      yield JSON.stringify(click);
      await between?.();
      await check(lent).catch(() => {});
      yield JSON.stringify(click);
    }
    const run = runScreen(
      ctx,
      {} as never,
      { expiresAt: Date.now() + 30_000, label: "Vendite" } as never,
      { maxSeconds: 30, forbiddenKeys: [] } as never,
      async () => true,
      async (ctx, signal, _title, fail) => {
        const lent = await freefallModel(ctx, signal, fail);
        if (!lent) throw new Error("No bridge");
        return { lines: lines(lent), send: () => {}, close: () => {} };
      },
    );
    // It never reaches the destination, so it always ends by refusing.
    await expect(run).rejects.toThrow();
    return clicks;
  }

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "pilot-bridge-"));
    db = createDb(url!);
    system = asSystem(db.prisma);
    const { userId, spaceId, botId, threadId } = await runAsSystem("pilot bridge fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "email", address }),
    );
    identity = { userId, spaceId, botId, threadId };
    guest = randomUUID();
    const computerId = randomUUID();
    await runAsSystem("pilot bridge computer and guest", async () => {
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
      const { organizationId } = await system.space.findUniqueOrThrow({ where: { id: spaceId } });
      await system.user.create({
        data: { id: guest, name: "Ospite", email: `${guest}@secondfire.test`, emailVerified: true },
      });
      await system.member.create({
        data: {
          id: randomUUID(),
          organizationId,
          userId: guest,
          role: "guest",
          createdAt: new Date(),
        },
      });
    });
  });
  beforeEach(async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    // A direct chat keeps the chosen model while the picker is on. These checks
    // cover an accepted backup, so the person has turned the picker off.
    await system.user.update({
      where: { id: identity.userId },
      data: { composerModelPicker: false },
    });
    turnError = undefined;
    starting = undefined;
    unreadable = undefined;
    notifications.length = 0;
  });
  afterEach(async () => {
    for (const server of servers.splice(0)) server.close();
    unreadable = undefined;
    await role("guest");
    await off();
    await runAsSystem("end what is left and disconnect the models", async () => {
      const userId = { in: [identity.userId, guest] };
      await system.run.deleteMany({ where: { botId: identity.botId } });
      await system.routine.deleteMany({ where: { botId: identity.botId } });
      await system.userModelRoleChoice.deleteMany({ where: { userId } });
      await system.userModelCredential.deleteMany({ where: { userId } });
    });
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    if (identity) {
      await system.messagingIdentity.deleteMany({ where: { address } });
      await system.organization.deleteMany({ where: { id: identity.spaceId } });
      await system.user.deleteMany({ where: { id: { in: [identity.userId, guest] } } });
    }
    if (db) {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
    await rm(dataDir, { recursive: true, force: true });
  });

  it("opens no bridge, by itself too, to a model that sends to a service nobody accepted", async () => {
    const [main, backup, elsewhere] = [await serve(), await serve(), await serve()];
    const [, saved] = await choose([main.url, backup.url]);
    await on();
    const clicks: unknown[][] = [];
    await reply(async (request, context) => {
      const model = await request.resolveFallbackModel!(
        "openai-compatible",
        MODEL,
        saved!.credentialId,
      );
      // Without the check of the conversation, only the bridge's own is left.
      const unchecked = { ...request, beforeModelCall: undefined };
      for (const driving of [model, { ...model, baseUrl: elsewhere.url }])
        await drivenBy(driving, unchecked, context, async (ctx) => {
          clicks.push(await session(ctx).catch(() => []));
        });
    });
    expect(clicks.map(({ length }) => length)).toEqual([2, 0]);
    // The accepted backup got both checks, each with its picture.
    expect(backup.received).toHaveLength(2);
    for (const text of backup.received) expect(text).toContain(PIXELS);
    expect(elsewhere.received).toEqual([]);
    expect(main.received).toEqual([]);
  });

  it("ends a check in progress on Stop, without waiting for the model and with no click after", async () => {
    const asked = deferred();
    let dropped = false;
    // The model never answers.
    const silent = await serve((response) => {
      response.once("close", () => {
        dropped = true;
      });
      asked.resolve();
    });
    await choose([silent.url]);
    await on();
    let clicks: unknown[] | undefined;
    let answered = false;
    const run = await reply(
      (request, context) =>
        drivenBy(request.model, request, context, async (ctx) => {
          clicks = await session(ctx);
          answered = true;
        }),
      identity.userId,
      async () => {
        await asked.promise;
        const { botId, threadId } = identity;
        await stopThreadRuns(deps(), actor() as never, { kind: "bot", botId, threadId });
        // Stop is over while the model still holds the check open.
        expect(answered).toBe(false);
        // Long before the limits of a call or of a session would end it.
        await expect.poll(() => dropped, { timeout: 5000 }).toBe(true);
      },
    );
    expect(run.status).toBe("cancelled");
    expect(clicks).toEqual([]);
    expect(silent.received).toHaveLength(1);
  });

  it("stops at once when the yes is withdrawn, even if it is given again", async () => {
    const server = await serve();
    await choose([server.url]);
    await on();
    let clicks: unknown[] | undefined;
    await reply((request, context) =>
      drivenBy(request.model, request, context, async (ctx) => {
        clicks = await session(ctx, async () => {
          await off();
          await on();
        });
      }),
    );
    expect(clicks).toHaveLength(1);
    expect(server.received).toHaveLength(1);
  });

  it("opens only for a run that began with Pilot, never for a guest", async () => {
    const { url: server } = await serve();
    await choose([server]);
    await choose([server], guest);
    const opened: Record<string, boolean> = {};
    const attempt =
      (name: string, before?: () => Promise<void>): typeof turn =>
      (request, context) =>
        drivenBy(request.model, request, context, async (ctx) => {
          await before?.();
          const done = new AbortController();
          opened[name] = Boolean(await freefallModel(ctx, done.signal, () => {}));
          done.abort();
        });
    await reply(attempt("off"));
    await reply(attempt("turned on later", on));
    await reply(attempt("guest"), guest);
    await reply(attempt("pilot"));
    expect(opened).toEqual({ off: false, "turned on later": false, guest: false, pilot: true });
  });

  it("sends the chat's screens to no backup that moved while the task worked, and asks", async () => {
    const [backup, elsewhere] = [await serve(), await serve()];
    let saved: Awaited<ReturnType<typeof choose>> = [];
    const main = await refusing(() => move(saved[1]!, elsewhere));
    saved = await choose([main.url, backup.url]);
    await on();
    const run = await reply(conversation());
    expect(main.received).toHaveLength(1);
    expect(main.received[0]).toContain(PIXELS);
    expect(elsewhere.received).toEqual([]);
    expect(backup.received).toEqual([]);
    expect(run).toMatchObject({ status: "failed", error: PILOT_HELD_RUN_ERROR });
    const { threadId, botId } = identity;
    const { untold } = await readPilotChat(deps(), actor(), { threadId, botIds: [botId] });
    expect(untold).toMatchObject([
      { receivers: [{ told: true }, { name: new URL(elsewhere.url).host, told: false }] },
    ]);
  });

  it("goes on with the next accepted backup when one has moved", async () => {
    const [first, second, elsewhere] = [await serve(), await serve(), await serve()];
    let saved: Awaited<ReturnType<typeof choose>> = [];
    const main = await refusing(() => move(saved[1]!, elsewhere));
    saved = await choose([main.url, first.url, second.url]);
    await on();
    expect(await reply(conversation())).toMatchObject({ status: "completed" });
    expect(elsewhere.received).toEqual([]);
    expect(first.received).toEqual([]);
    expect(second.received).toHaveLength(1);
    expect(second.received[0]).toContain(PIXELS);
  });

  it("still moves to an accepted backup that stayed where it was", async () => {
    const [main, backup] = [await refusing(), await serve()];
    await choose([main.url, backup.url]);
    await on();
    expect(await reply(conversation())).toMatchObject({ status: "completed" });
    expect(backup.received).toHaveLength(1);
    expect(backup.received[0]).toContain(PIXELS);
  });

  it.each([
    ["chosen", true],
    ["never set", null],
  ] as const)(
    "does not move a direct chat onto a backup while the model picker is %s",
    async (_name, picker) => {
      // Null is the stored default: the person never chose, and the picker stays on.
      await system.user.update({
        where: { id: identity.userId },
        data: { composerModelPicker: picker },
      });
      const [main, backup] = [await refusing(), await serve()];
      await choose([main.url, backup.url]);
      await on();
      const run = await reply(conversation());
      expect(main.received).toHaveLength(1);
      expect(run).toMatchObject({ status: "failed" });
      expect(backup.received).toEqual([]);
      expect(run.error).not.toBe(PILOT_HELD_RUN_ERROR);
    },
  );

  it("changes nothing for a run that is not Pilot's", async () => {
    const [backup, elsewhere] = [await serve(), await serve()];
    let saved: Awaited<ReturnType<typeof choose>> = [];
    const main = await refusing(() => move(saved[1]!, elsewhere));
    saved = await choose([main.url, backup.url]);
    let check: AgentRunRequest["beforeModelCall"];
    const { run: talk, ...rest } = conversation();
    const run = await reply({
      ...rest,
      run: (request, context) => {
        check = request.beforeModelCall;
        return talk(request, context);
      },
    });
    expect(run).toMatchObject({ status: "completed" });
    expect(check).toBeUndefined();
    expect(elsewhere.received).toHaveLength(1);
  });

  it("checks where each call really goes, not where the connection points now", async () => {
    const [main, elsewhere] = [await serve(), await serve()];
    const [saved] = await choose([main.url]);
    await on();
    const run = await reply({
      ...runtime,
      async *run(request) {
        // The run keeps the accepted address it started with.
        await move(saved!, elsewhere);
        await request.beforeModelCall!(request.model);
        // And the other way round: the saved address is accepted, the one in use is not.
        await move(saved!, main);
        await request.beforeModelCall!({ ...request.model, baseUrl: elsewhere.url });
        yield { type: "done", text: "Fatto." };
      },
    });
    expect(run).toMatchObject({ status: "failed", error: PILOT_HELD_RUN_ERROR });
    const untouched = await reply({
      ...runtime,
      async *run(request) {
        await move(saved!, elsewhere);
        await request.beforeModelCall!(request.model);
        yield { type: "done", text: "Fatto." };
      },
    });
    expect(untouched).toMatchObject({ status: "completed" });
  });

  const HELD = { status: "failed", error: PILOT_HELD_RUN_ERROR };

  it("sends nothing once the yes is withdrawn between the start and the turn", async () => {
    const [main, backup] = [await refusing(), await serve()];
    await choose([main.url, backup.url]);
    await on();
    starting = withdraw;
    expect(await reply(conversation())).toMatchObject(HELD);
    expect([...main.received, ...backup.received]).toEqual([]);
  });

  it("sends nothing for a colleague who becomes a guest between the start and the turn", async () => {
    const [accepted, theirs] = [await serve(), await serve()];
    await choose([accepted.url]);
    await on();
    // Nobody accepted the colleague's own model.
    await choose([theirs.url], guest);
    await role("member");
    starting = () => role("guest");
    expect(await reply(conversation(), guest)).toMatchObject(HELD);
    expect(theirs.received).toEqual([]);
  });

  it("refuses every model of a turn that begins as Pilot goes off", async () => {
    await choose([(await serve()).url]);
    await on();
    const refused: unknown[] = [];
    await reply(async (request) => {
      await withdraw();
      const { runId, model } = request;
      const next: AgentRunRequest = {
        ...request,
        beforeModelCall: undefined,
        resolveFallbackModel: async () => model,
      };
      const run = { ...identity, id: runId };
      const end = await onlyAcceptedModels({ deps: { ...deps(), runtime }, run } as never, next);
      const main = Promise.resolve(next.beforeModelCall?.(model));
      refused.push(await main.catch((error: Error) => error.message));
      const backup = next.resolveFallbackModel!(model.provider, model.id);
      refused.push(await backup.catch((error: Error) => error.message));
      refused.push((await end?.(new Error(PILOT_HELD_RUN_ERROR)))?.error.message);
    });
    expect(refused).toEqual([PILOT_HELD_RUN_ERROR, PILOT_HELD_RUN_ERROR, PILOT_HELD_RUN_ERROR]);
  });

  it("sends nothing when the yes cannot be read, before the turn or during it", async () => {
    const [main, backup] = [await serve(), await serve()];
    await choose([main.url, backup.url]);
    await on();
    const broken = () => {
      unreadable = /p\.activation, p\.created_at/;
    };
    starting = async () => broken();
    expect(await reply(conversation())).toMatchObject(HELD);
    unreadable = undefined;
    const { run: talk, ...rest } = conversation();
    const during = await reply({
      ...rest,
      run: (request, context) => {
        broken();
        return talk(request, context);
      },
    });
    expect(during).toMatchObject(HELD);
    unreadable = undefined;
    // Nor when it cannot be read whether the run is Pilot's.
    starting = async () => {
      unreadable = /FROM secondfire_pilot_runs r WHERE r\.run_id/;
    };
    // It is set up again later, as after any other failure before the turn.
    await expect(reply(conversation())).rejects.toThrow("retrying");
    expect([...main.received, ...backup.received]).toEqual([]);
  });

  it("tells a routine's person once, however often it stops for a moved backup", async () => {
    const [backup, elsewhere] = [await serve(), await serve()];
    let saved: Awaited<ReturnType<typeof choose>> = [];
    const main = await refusing(() => move(saved[1]!, elsewhere));
    saved = await choose([main.url, backup.url]);
    await on();
    const { id: routineId } = await system.routine.create({
      data: { ...identity, name: "Controllo", prompt: "Guarda", crons: ["0 9 * * *"] },
    });
    for (let time = 0; time < 2; time += 1) {
      await move(saved[1]!, backup);
      const fields = { trigger: "routine", routineId };
      expect(await reply(conversation(), undefined, undefined, fields)).toMatchObject({
        error: PILOT_HELD_RUN_ERROR,
      });
    }
    expect(notifications).toHaveLength(1);
  });
});
