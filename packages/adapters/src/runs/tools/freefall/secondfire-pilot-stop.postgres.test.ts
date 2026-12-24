import { randomUUID } from "node:crypto";
import type {
  AdapterContext,
  ComputerRef,
  PageBrowserCommand,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  asSystem,
  createDb,
  provisionMessagingIdentity,
  readChatPilot,
  readPilot,
  runAsSystem,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@rakazo/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { USER_COMPUTER_ACT_TOOL } from "../../../computers/host/user-computer-tools.js";
import { cancelThreadRuns, finishThreadStop, stopThreadRuns } from "../../lifecycle/thread-stop.js";
import { admitPilotWork, turnOffBurnedStarts } from "./pilot-admission.js";
import { pilotComputer } from "./pilot-stop.js";
import { switchPilot } from "./pilot-switch.js";

const url = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE === "1" && url ? describe : describe.skip;

/** Whether the promise settled within a moment: a transaction waiting on a lock does not. */
const settled = async (promise: Promise<unknown>) =>
  Promise.race([
    promise.then(
      () => true,
      () => true,
    ),
    new Promise((resolve) => setTimeout(() => resolve(false), 400)),
  ]);

describePostgres("Pilot Stop on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let identity: { userId: string; spaceId: string; botId: string; threadId: string };
  let otherBot: string;
  let computerId: string;
  const address = `pilot-stop-${randomUUID()}@rakazo.test`;
  let starts = 0;
  /** The bot's Docker computer as the supervisor shows it: its current start, if it runs. */
  const machine = {
    boot: undefined as string | undefined,
    answers: true,
    /** Too full to run its own shutdown, but Docker can still turn it off from outside. */
    full: false,
    onStop: undefined as (() => Promise<unknown>) | undefined,
  };
  const asked: Array<{
    command: string;
    boot?: string;
    pilotBoot?: string;
    check?: true;
    force?: true;
    keep?: string;
  }> = [];
  const events = { notify: vi.fn(), publishSpaceChange: vi.fn() };

  const pageBrowser = async (
    _computer: ComputerRef,
    command: PageBrowserCommand,
    context: AdapterContext,
  ) => {
    const boot = "boot" in command ? String(command.boot) : undefined;
    const check = command.command === "freefall_stop" ? command.check : undefined;
    const force = command.command === "freefall_stop" ? command.force : undefined;
    asked.push({
      command: command.command,
      boot,
      pilotBoot: context.pilotBoot,
      ...(check && { check }),
      ...(force && { force }),
    });
    if (command.command === "freefall_boot")
      return machine.boot ? { ok: true, boot: machine.boot } : { ok: false };
    if (command.command !== "freefall_stop") throw new Error("Unexpected command");
    if (!machine.answers && !(machine.full && force)) throw new Error("Docker is not answering");
    // Another Stop lands while this one is being answered.
    const landed = machine.onStop;
    machine.onStop = undefined;
    await landed?.();
    // Asked only to check: the start ended, or it still runs.
    if (machine.boot === boot && check) return { ok: false };
    if (machine.boot === boot) machine.boot = undefined;
    return { ok: true, stopped: true };
  };
  const sandbox = { pageBrowser } as unknown as SandboxProvider;
  const deps = () => ({ prisma: system, sandbox, events: events as unknown as ThreadEvents });
  const actor = () => ({ spaceId: identity.spaceId, userId: identity.userId }) as Actor;
  const context = (runId: string): AdapterContext => ({
    operationId: "run",
    traceId: "run",
    spaceId: identity.spaceId,
    userId: identity.userId,
    botId: identity.botId,
    runId,
    signal: AbortSignal.timeout(60_000),
  });
  /** Starts the computer when it is off; a Pilot run's request on another start gets 409. */
  const start = (runContext: AdapterContext) => async () => {
    const keep = runContext.pilotKeep;
    asked.push({ command: "provision", pilotBoot: runContext.pilotBoot, ...(keep && { keep }) });
    if (runContext.pilotBoot && runContext.pilotBoot !== machine.boot)
      throw new Error(
        'sandbox provision failed: 409 {"ok":false,"error":"pilot_computer_stopped"}',
      );
    starts += 1;
    machine.boot ??= `start-${starts}`;
    const ref = { id: "container-1", botId: identity.botId, kind: "docker", providerRef: "c" };
    return ref as ComputerRef;
  };
  /** The computer's start as provisionComputer lets work on: in order with Stop. */
  const provision =
    (runContext: AdapterContext, prisma: PrismaClient = system) =>
    () =>
      admitPilotWork({ prisma, sandbox }, computerId, runContext, start(runContext));
  const chat = () =>
    runAsSystem("pilot stop chat", async () => {
      // A chat of its own each time: the bot has one main chat, and many helper chats.
      const { spaceId, userId, botId } = identity;
      const thread = await system.thread.create({
        data: { spaceId, userId, helperBotId: botId, nextMessageSeq: 1 },
      });
      return thread.id;
    });
  const startRun = (threadId: string) =>
    runAsSystem("pilot stop run", async () => {
      const { spaceId, userId, botId } = identity;
      const scope = { spaceId, userId, botId, threadId };
      const task = await system.task.create({
        data: { ...scope, status: "running", prompt: "Prova" },
      });
      const run = await system.run.create({
        data: { ...scope, taskId: task.id, status: "running", trigger: "user" },
      });
      return run.id;
    });
  const begin = async (threadId: string) => {
    const runId = await startRun(threadId);
    const runContext = context(runId);
    const run = { ...identity, id: runId, threadId };
    await pilotComputer(deps(), run, computerId, runContext, provision(runContext));
    return { runId, run, runContext };
  };
  const stop = (threadId: string, stopId?: string) =>
    stopThreadRuns(
      deps(),
      actor(),
      { kind: "bot", botId: identity.botId, threadId },
      undefined,
      stopId,
    );
  const recorded = async (runId: string) =>
    (
      await system.$queryRaw<Array<{ boot: string }>>`
        SELECT boot FROM secondfire_pilot_runs WHERE run_id = ${runId}`
    )[0]?.boot;
  const stopsAsked = () =>
    asked
      .filter((item) => item.command === "freefall_stop" && !item.check)
      .map((item) => item.boot);
  /** Work that may be turned away: the run ends, as the worker ends it after an error. */
  const tryRun = async (threadId: string) => {
    const runId = await startRun(threadId);
    const runContext = context(runId);
    const work = pilotComputer(
      deps(),
      { ...identity, id: runId },
      computerId,
      runContext,
      provision(runContext),
    ).finally(() =>
      runAsSystem("end the run", () =>
        system.run.update({ where: { id: runId }, data: { status: "failed" } }),
      ),
    );
    return { runId, runContext, work };
  };

  beforeAll(async () => {
    db = createDb(url!);
    system = asSystem(db.prisma);
    const provisioned = await runAsSystem("pilot stop fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "email", address }),
    );
    const { userId, spaceId, botId, threadId } = provisioned;
    identity = { userId, spaceId, botId, threadId };
    computerId = randomUUID();
    otherBot = randomUUID();
    await runAsSystem("pilot stop computer", async () => {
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
      await system.bot.create({
        data: { id: otherBot, spaceId, userId, name: "Altro", color: "#4F5BD5" },
      });
    });
  });
  beforeEach(() => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    vi.stubEnv(
      "SECONDFIRE_FREEFALL_BOTS",
      JSON.stringify([{ spaceId: identity.spaceId, botId: identity.botId }]),
    );
    Object.assign(machine, { boot: undefined, answers: true, full: false, onStop: undefined });
    asked.length = 0;
  });
  afterEach(() => {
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
  });

  it("marks the start as Stop commits: work after it waits for the computer to turn off and starts it anew", async () => {
    const first = await chat();
    const a = await begin(first);
    const boot = await recorded(a.runId);
    expect(boot).toBe(machine.boot);
    // Stop's transaction flipped the run and marked the start, and has not committed yet.
    const inside = deferred();
    const commit = deferred();
    const target = { kind: "bot" as const, botId: identity.botId, threadId: first };
    const cancelled = system.$transaction(async (tx) => {
      const result = await cancelThreadRuns(actor(), target, undefined, undefined, "stop-a")(tx);
      inside.resolve();
      await commit.promise;
      return result;
    }, THREAD_LOCK_TRANSACTION_OPTIONS);
    await inside.promise;
    // New work in another chat finds the computer still on that start and waits for Stop.
    const b = await startRun(await chat());
    const bContext = context(b);
    const next = pilotComputer(
      deps(),
      { ...identity, id: b },
      computerId,
      bContext,
      provision(bContext),
    );
    expect(await settled(next)).toBe(false);
    commit.resolve();
    const outcome = await finishThreadStop(deps(), actor(), target, await cancelled);
    expect(outcome).toEqual({ state: "stopped", commandStarted: false });
    await next;
    // It never used the start Stop asked for: it started the computer anew.
    expect(bContext.pilotBoot).toBe(machine.boot);
    expect(bContext.pilotBoot).not.toBe(boot);
    expect(await recorded(b)).toBe(bContext.pilotBoot);
    // The same Stop again keeps its outcome and never reaches the new work.
    expect(await stop(first, "stop-a")).toEqual({ state: "stopped", commandStarted: false });
    expect(new Set(stopsAsked())).toEqual(new Set([boot]));
    expect(machine.boot).toBe(bContext.pilotBoot);
  });

  it("lets work that recorded the start first commit, then Stop marks that start", async () => {
    const first = await chat();
    const a = await begin(first);
    const boot = await recorded(a.runId);
    // The other chat's run holds its transaction open right after recording the same start.
    const inside = deferred();
    const commit = deferred();
    const paused = new Proxy(system, {
      get(target, property) {
        if (property === "$transaction")
          return (work: (tx: unknown) => Promise<unknown>) =>
            target.$transaction(async (tx) => {
              const result = await work(tx);
              inside.resolve();
              await commit.promise;
              return result;
            });
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const b = await startRun(await chat());
    const bContext = context(b);
    const recording = pilotComputer(
      { prisma: paused, sandbox },
      { ...identity, id: b },
      computerId,
      bContext,
      provision(bContext),
    );
    await inside.promise;
    const stopping = stop(first, "stop-b");
    expect(await settled(stopping)).toBe(false);
    commit.resolve();
    await recording;
    // It recorded before Stop marked the start, so the work on that start ends with it.
    expect(bContext.pilotBoot).toBe(boot);
    expect(await stopping).toEqual({ state: "stopped", commandStarted: false });
    expect(machine.boot).toBeUndefined();
    const c = await begin(await chat());
    expect(c.runContext.pilotBoot).toBe(machine.boot);
    expect(c.runContext.pilotBoot).not.toBe(boot);
  });

  it("turns new work away while a Stop is not confirmed, and frees the start once Docker answers", async () => {
    const first = await chat();
    await begin(first);
    const boot = machine.boot;
    machine.answers = false;
    expect(await stop(first, "stop-c")).toEqual({ state: "unconfirmed", commandStarted: false });
    // New work in the same chat asks Docker again and is turned away without a start.
    asked.length = 0;
    const turned = await tryRun(first);
    await expect(turned.work).rejects.toThrow("has not confirmed an earlier Stop");
    expect(asked.map((item) => item.command)).toEqual(["freefall_stop"]);
    expect(machine.boot).toBe(boot);
    expect(await recorded(turned.runId)).toBeUndefined();
    // Docker answers again: Stop pressed again without an id finds that start and turns it off.
    machine.answers = true;
    events.publishSpaceChange.mockClear();
    expect(await stop(first)).toEqual({ state: "stopped", commandStarted: false });
    // Every open app reads the outcome again.
    expect(events.publishSpaceChange).toHaveBeenCalledWith(identity.spaceId, "runs");
    expect(machine.boot).toBeUndefined();
    // The id it was asked with reads the same, even when Docker goes quiet again.
    machine.answers = false;
    expect(await stop(first, "stop-c")).toEqual({ state: "stopped", commandStarted: false });
    // Silent on a later Stop, then answering: the next work frees the start by itself.
    machine.answers = true;
    await begin(first);
    const second = machine.boot;
    machine.answers = false;
    expect(await stop(first, "stop-c2")).toEqual({ state: "unconfirmed", commandStarted: false });
    machine.answers = true;
    asked.length = 0;
    const next = await tryRun(await chat());
    await next.work;
    expect(asked.map((item) => item.command)).toEqual([
      "freefall_stop",
      "provision",
      "freefall_boot",
    ]);
    expect(stopsAsked()).toEqual([second]);
    expect(next.runContext.pilotBoot).toBe(machine.boot);
    expect(next.runContext.pilotBoot).not.toBe(second);
    expect(await stop(first, "stop-c2")).toEqual({ state: "stopped", commandStarted: false });
  });

  it("keeps work of a bot taken off the list away from a start a Stop burned", async () => {
    const first = await chat();
    await begin(first);
    const boot = machine.boot;
    machine.answers = false;
    expect(await stop(first, "stop-l")).toEqual({ state: "unconfirmed", commandStarted: false });
    // Off the list, its work is not Pilot work, and still never uses that start.
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    asked.length = 0;
    const turned = await tryRun(await chat());
    await expect(turned.work).rejects.toThrow("has not confirmed an earlier Stop");
    expect(asked.map((item) => item.command)).toEqual(["freefall_stop"]);
    machine.answers = true;
    asked.length = 0;
    const next = await tryRun(await chat());
    await next.work;
    expect(asked.map((item) => item.command)).toEqual(["freefall_stop", "provision"]);
    expect(machine.boot).toBeDefined();
    expect(machine.boot).not.toBe(boot);
    expect(await stop(first, "stop-l")).toEqual({ state: "stopped", commandStarted: false });
  });

  it("keeps a start burned when its chat is deleted before the computer turned off", async () => {
    const first = await chat();
    await begin(first);
    const boot = machine.boot;
    // Stop's transaction committed; the chat goes before its computer was turned off.
    const target = { kind: "bot" as const, botId: identity.botId, threadId: first };
    await system.$transaction(
      (tx) => cancelThreadRuns(actor(), target, undefined, undefined, "stop-m")(tx),
      THREAD_LOCK_TRANSACTION_OPTIONS,
    );
    await runAsSystem("delete the chat", () => system.thread.delete({ where: { id: first } }));
    asked.length = 0;
    const next = await begin(await chat());
    expect(stopsAsked()).toEqual([boot]);
    expect(next.runContext.pilotBoot).toBe(machine.boot);
    expect(next.runContext.pilotBoot).not.toBe(boot);
  });

  it("keeps a resumed Pilot run on its start, and never starts the computer again for it", async () => {
    const a = await begin(await chat());
    const boot = machine.boot;
    // The bot left the list, then the worker restarted: the run still names its start.
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    asked.length = 0;
    const resumed = context(a.runId);
    await pilotComputer(deps(), a.run, computerId, resumed, provision(resumed));
    expect(resumed.pilotBoot).toBe(boot);
    expect(asked).toEqual([{ command: "provision", pilotBoot: boot }]);
    // Once that start ended, it ends with a clear error instead of starting the computer.
    machine.boot = undefined;
    asked.length = 0;
    const again = context(a.runId);
    await expect(pilotComputer(deps(), a.run, computerId, again, provision(again))).rejects.toThrow(
      "Stop turned off the computer this task started on",
    );
    expect(asked).toEqual([{ command: "provision", pilotBoot: boot }]);
    expect(machine.boot).toBeUndefined();
  });

  it("never turns off a computer another bot can use, and leaves bots outside the list alone", async () => {
    const first = await chat();
    await begin(first);
    const boot = machine.boot;
    await runAsSystem("share the computer", () =>
      system.bot.update({ where: { id: otherBot }, data: { computerId } }),
    );
    try {
      expect(await stop(first, "stop-d")).toEqual({ state: "unconfirmed", commandStarted: false });
      expect(stopsAsked()).toEqual([]);
      expect(machine.boot).toBe(boot);
    } finally {
      await runAsSystem("unshare the computer", () =>
        system.bot.update({ where: { id: otherBot }, data: { computerId: null } }),
      );
    }
    // Private again, the same request turns that start off.
    expect(await stop(first, "stop-d")).toEqual({ state: "stopped", commandStarted: false });
    // A bot outside the list records nothing, and its Stop finds nothing to turn off.
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    asked.length = 0;
    const free = await chat();
    const plain = await begin(free);
    expect(plain.runContext.pilotBoot).toBeUndefined();
    expect(await recorded(plain.runId)).toBeUndefined();
    expect(await stop(free, "stop-e")).toEqual({ state: "nothing", commandStarted: false });
    expect(asked.map((item) => item.command)).toEqual(["provision"]);
  });

  it("gives every request an explicit outcome that lasts as long as its id", async () => {
    const idle = await chat();
    expect(await stop(idle)).toEqual({ state: "nothing", commandStarted: false });
    expect(await stop(idle, "stop-f")).toEqual({ state: "nothing", commandStarted: false });
    // The same id never stops later work, and never inherits another request's outcome.
    const later = await begin(idle);
    expect(await stop(idle, "stop-f")).toEqual({ state: "nothing", commandStarted: false });
    expect(await recorded(later.runId)).toBe(machine.boot);
    // Once that start is off, a second press without an id finds nothing left to turn off.
    expect(await stop(idle, "stop-g")).toEqual({ state: "stopped", commandStarted: false });
    expect(await stop(idle)).toEqual({ state: "nothing", commandStarted: false });
    // The outcome stays after the run is deleted.
    await runAsSystem("delete the stopped run", () =>
      system.run.delete({ where: { id: later.runId } }),
    );
    expect(await stop(idle, "stop-g")).toEqual({ state: "stopped", commandStarted: false });
  });

  it("confirms a command on the person's device only once it finished with a known result", async () => {
    const first = await chat();
    const a = await begin(first);
    const effect = (status: string) =>
      runAsSystem("device command", () =>
        system.externalEffect.create({
          data: {
            spaceId: identity.spaceId,
            runId: a.runId,
            kind: USER_COMPUTER_ACT_TOOL,
            status,
            idempotencyKey: randomUUID(),
            request: {},
          },
        }),
      );
    const unknown = await effect("uncertain");
    const running = await effect("executing");
    const waiting = { state: "unconfirmed", commandStarted: true };
    expect(await stop(first, "stop-h")).toEqual(waiting);
    const finish = (id: string, result: object) =>
      runAsSystem("device answer", () =>
        system.externalEffect.update({ where: { id }, data: { status: "completed", result } }),
      );
    // A later answer closes Stop only once every command proved it ended.
    await finish(running.id, { completed: 0, stopped: true, uncertain: false });
    expect(await stop(first, "stop-h")).toEqual(waiting);
    await finish(unknown.id, { completed: 0, stopped: true, uncertain: true });
    expect(await stop(first, "stop-h")).toEqual(waiting);
    await finish(unknown.id, { completed: 1, verified: true });
    expect(await stop(first, "stop-h")).toEqual({ state: "stopped", commandStarted: true });
  });

  it("leaves Stop unconfirmed when its chat or the computer's record goes while the start still runs", async () => {
    const unconfirmed = { state: "unconfirmed", commandStarted: false };
    const stopCommitted = (threadId: string, stopId: string) => {
      const target = { kind: "bot" as const, botId: identity.botId, threadId };
      return system
        .$transaction(
          (tx) => cancelThreadRuns(actor(), target, undefined, undefined, stopId)(tx),
          THREAD_LOCK_TRANSACTION_OPTIONS,
        )
        .then((committed) => ({ target, committed }));
    };
    // A burned start whose record is gone is not proof that it ended.
    const lost = await chat();
    await begin(lost);
    machine.answers = false;
    const rowGone = await stopCommitted(lost, "stop-o");
    await system.$executeRaw`DELETE FROM secondfire_pilot_burned_starts WHERE boot = ${machine.boot}`;
    expect(await finishThreadStop(deps(), actor(), rowGone.target, rowGone.committed)).toEqual(
      unconfirmed,
    );
    machine.boot = undefined;
    // The chat goes after Stop committed, while the computer does not answer.
    const first = await chat();
    await begin(first);
    machine.answers = false;
    const chatGone = await stopCommitted(first, "stop-p");
    await runAsSystem("delete the chat", () => system.thread.delete({ where: { id: first } }));
    expect(await finishThreadStop(deps(), actor(), chatGone.target, chatGone.committed)).toEqual(
      unconfirmed,
    );
    // The computer's record goes while its start still runs: the computer is only asked.
    machine.answers = true;
    const second = await chat();
    await begin(second);
    const boot = machine.boot;
    const recordGone = await stopCommitted(second, "stop-q");
    await runAsSystem("delete the computer record", () =>
      system.computer.delete({ where: { id: computerId } }),
    );
    try {
      asked.length = 0;
      expect(
        await finishThreadStop(deps(), actor(), recordGone.target, recordGone.committed),
      ).toEqual(unconfirmed);
      expect(asked).toEqual([{ command: "freefall_stop", boot, check: true }]);
      expect(machine.boot).toBe(boot);
      // Once that start ended, the same request reads it as stopped.
      machine.boot = undefined;
      expect(await stop(second, "stop-q")).toEqual({ state: "stopped", commandStarted: false });
    } finally {
      await runAsSystem("restore the computer", async () => {
        const { spaceId, userId, botId } = identity;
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
    }
  });

  it("asks again, without an id, only what this chat left unconfirmed for what it stops now", async () => {
    const nothing = { state: "nothing", commandStarted: false };
    const stopped = { state: "stopped", commandStarted: false };
    const first = await chat();
    const bot = { kind: "bot" as const, botId: identity.botId, threadId: first };
    const again = (
      target: Parameters<typeof stopThreadRuns>[2],
      scope?: Parameters<typeof stopThreadRuns>[3],
    ) => stopThreadRuns(deps(), actor(), target, scope);
    const unconfirmedRun = async () => {
      const run = await begin(first);
      machine.answers = false;
      expect(await stop(first, `stop-${run.runId}`)).toEqual({
        state: "unconfirmed",
        commandStarted: false,
      });
      machine.answers = true;
      asked.length = 0;
      return run;
    };
    const a = await unconfirmedRun();
    const boot = machine.boot;
    // A group the bot left, another person's runs, a helper, another routine run, another chat.
    expect(await again({ kind: "group", memberBotIds: [otherBot], threadId: first })).toEqual(
      nothing,
    );
    expect(await again({ ...bot, onlyUserId: randomUUID() })).toEqual(nothing);
    expect(await again(bot, randomUUID())).toEqual(nothing);
    expect(await again(bot, { routineId: randomUUID(), runId: randomUUID() })).toEqual(nothing);
    expect(await again({ ...bot, threadId: await chat() })).toEqual(nothing);
    // None of them reaches a computer.
    expect(asked).toEqual([]);
    expect(machine.boot).toBe(boot);
    // The routine run it names is asked again.
    expect(await again(bot, { routineId: randomUUID(), runId: a.runId })).toEqual(stopped);
    expect(stopsAsked()).toEqual([boot]);
    // So is a Stop of the person's own runs.
    const b = await unconfirmedRun();
    expect(await again({ ...bot, onlyUserId: identity.userId })).toEqual(stopped);
    expect(stopsAsked()).toEqual([b.runContext.pilotBoot]);
    expect(await stop(first, `stop-${b.runId}`)).toEqual(stopped);
    // Nothing is left unconfirmed: the next press reaches no computer.
    asked.length = 0;
    expect(await again({ ...bot, onlyUserId: identity.userId })).toEqual(nothing);
    expect(asked).toEqual([]);
  });

  it("lets work off the list onto the computer in order with Stop, whichever commits first", async () => {
    const first = await chat();
    await begin(first);
    const boot = machine.boot;
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    const target = { kind: "bot" as const, botId: identity.botId, threadId: first };
    // Stop first: its transaction burned the start and has not committed yet.
    const inside = deferred();
    const commit = deferred();
    const cancelled = system.$transaction(async (tx) => {
      const result = await cancelThreadRuns(actor(), target, undefined, undefined, "stop-r")(tx);
      inside.resolve();
      await commit.promise;
      return result;
    }, THREAD_LOCK_TRANSACTION_OPTIONS);
    await inside.promise;
    // The computer's own wake finds that start running, and waits to be let on. Stop came
    // after it and wins: the wake ends with a clear refusal, and a new wake starts the computer.
    const wake = provision(context("wake"))();
    const refused = expect(wake).rejects.toThrow("Press Start again");
    expect(await settled(wake)).toBe(false);
    commit.resolve();
    const outcome = await finishThreadStop(deps(), actor(), target, await cancelled);
    expect(outcome).toEqual({ state: "stopped", commandStarted: false });
    await refused;
    await provision(context("wake-again"))();
    expect(machine.boot).toBeDefined();
    expect(machine.boot).not.toBe(boot);
    // Work first: it is let on under the lock, and a Stop that follows waits for it.
    vi.unstubAllEnvs();
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    vi.stubEnv(
      "SECONDFIRE_FREEFALL_BOTS",
      JSON.stringify([{ spaceId: identity.spaceId, botId: identity.botId }]),
    );
    const second = await chat();
    await begin(second);
    const running = machine.boot;
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    const admitted = deferred();
    const letOn = deferred();
    const paused = new Proxy(system, {
      get(prisma, property) {
        if (property === "$transaction")
          return (work: (tx: unknown) => Promise<unknown>) =>
            prisma.$transaction(async (tx) => {
              const result = await work(tx);
              admitted.resolve();
              await letOn.promise;
              return result;
            });
        const value = Reflect.get(prisma, property, prisma);
        return typeof value === "function" ? value.bind(prisma) : value;
      },
    });
    const work = provision(context("work"), paused)();
    await admitted.promise;
    const stopping = stop(second, "stop-s");
    expect(await settled(stopping)).toBe(false);
    letOn.resolve();
    await work;
    // Let on before Stop, the work was on that start, and ends with it.
    expect(await stopping).toEqual({ state: "stopped", commandStarted: false });
    expect(stopsAsked()).toContain(running);
    expect(machine.boot).toBeUndefined();
  });

  it("reads a group's members again under the chat's lock, so a bot removed meanwhile is never reached", async () => {
    const { spaceId, userId, botId } = identity;
    const { groupId, threadId } = await runAsSystem("pilot stop group", async () => {
      const group = await system.chatGroup.create({ data: { spaceId, userId, name: "Gruppo" } });
      await system.chatGroupMember.createMany({
        data: [
          { groupId: group.id, botId },
          { groupId: group.id, botId: otherBot },
        ],
      });
      const thread = await system.thread.create({
        data: { spaceId, userId, groupId: group.id, nextMessageSeq: 1 },
      });
      return { groupId: group.id, threadId: thread.id };
    });
    const asRead = { kind: "group" as const, memberBotIds: [botId, otherBot], threadId };
    await begin(threadId);
    const boot = machine.boot;
    machine.answers = false;
    expect(await stopThreadRuns(deps(), actor(), asRead, undefined, "stop-group")).toEqual({
      state: "unconfirmed",
      commandStarted: false,
    });
    machine.answers = true;
    asked.length = 0;
    // The bot leaves the group as removal does it: under the chat's lock, while a second Stop
    // read the members before.
    const inside = deferred();
    const commit = deferred();
    const removal = system.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM threads WHERE id = ${threadId} FOR UPDATE`;
      await tx.chatGroupMember.deleteMany({
        where: { botId, group: { thread: { id: threadId } } },
      });
      inside.resolve();
      await commit.promise;
    });
    await inside.promise;
    const again = stopThreadRuns(deps(), actor(), asRead);
    expect(await settled(again)).toBe(false);
    commit.resolve();
    await removal;
    expect(await again).toEqual({ state: "nothing", commandStarted: false });
    expect(asked).toEqual([]);
    expect(machine.boot).toBe(boot);
    // Back in the group, the bot's unconfirmed Stop is asked again.
    await runAsSystem("rejoin the group", () =>
      system.chatGroupMember.create({ data: { groupId, botId } }),
    );
    expect(await stopThreadRuns(deps(), actor(), asRead)).toEqual({
      state: "stopped",
      commandStarted: false,
    });
    expect(stopsAsked()).toEqual([boot]);
  });

  describe("turned on by its manager, without a server list", () => {
    const manager = () => ({ spaceId: identity.spaceId, userId: identity.userId });
    const set = (on: boolean) => switchPilot(deps(), manager(), identity.botId, on);
    const status = async (runId: string) =>
      (await system.run.findUniqueOrThrow({ where: { id: runId } })).status;
    const notes = async (threadId: string) =>
      (await system.message.findMany({ where: { threadId, role: "system" } })).map((message) =>
        JSON.stringify(message.blocks),
      );
    const inChat = (threadId: string) =>
      readChatPilot(system, { spaceId: identity.spaceId, threadId, botIds: [identity.botId] });
    beforeEach(async () => {
      vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
      // Ends what earlier tests left running as Pilot work.
      await set(false);
      asked.length = 0;
    });
    afterEach(async () => {
      Object.assign(machine, { answers: true, full: false });
      await set(false);
    });

    it("stops every Pilot run of the bot as it is turned off, and says so in each chat", async () => {
      expect(await set(true)).toMatchObject({ on: true, working: false });
      const [first, second, other] = [await chat(), await chat(), await chat()];
      const a = await begin(first);
      const member = randomUUID();
      await system.user.create({
        data: { id: member, name: "Prova", email: `${member}@rakazo.test`, emailVerified: true },
      });
      // Another member's work of the same bot counts too.
      const b = await begin(second);
      await system.run.update({ where: { id: b.runId }, data: { userId: member } });
      const waiting = await startRun(other);
      const boot = machine.boot;
      expect(await readPilot(system, manager(), identity.botId)).toMatchObject({ working: true });
      expect(await inChat(first)).toEqual({ working: true, unconfirmed: [] });
      expect(await inChat(other)).toEqual({ working: false, unconfirmed: [] });
      expect(await set(false)).toMatchObject({
        on: false,
        working: false,
        unconfirmedComputerId: null,
        stop: { state: "stopped", commandStarted: false },
      });
      expect(new Set(stopsAsked())).toEqual(new Set([boot]));
      expect(machine.boot).toBeUndefined();
      expect([await status(a.runId), await status(b.runId)]).toEqual(["cancelled", "cancelled"]);
      for (const thread of [first, second])
        expect(await notes(thread)).toEqual([expect.stringContaining("was turned off")]);
      // A run that never began as a Pilot run goes on with the bot's normal tools.
      expect(await status(waiting)).toBe("running");
      const plain = context(waiting);
      const run = { ...identity, id: waiting, threadId: other };
      await pilotComputer(deps(), run, computerId, plain, provision(plain));
      expect(plain.pilotBoot).toBeUndefined();
      await system.user.delete({ where: { id: member } }).catch(() => undefined);
    });

    it("never begins a Pilot run unseen while Pilot is being turned off", async () => {
      await set(true);
      const runId = await startRun(await chat());
      const runContext = context(runId);
      const run = { ...identity, id: runId };
      const starting = pilotComputer(deps(), run, computerId, runContext, async () => {
        const computer = await provision(runContext)();
        expect((await set(false)).stop).toBeUndefined();
        return computer;
      });
      await expect(starting).rejects.toThrow("Pilot was turned off while this task was starting");
      expect(await recorded(runId)).toBeUndefined();
    });

    it("says when the computer did not confirm, and turns a full one off from outside on restart", async () => {
      await set(true);
      const a = await begin(await chat());
      const boot = machine.boot;
      Object.assign(machine, { answers: false, full: true });
      expect(await set(false)).toMatchObject({
        unconfirmedComputerId: computerId,
        stop: { state: "unconfirmed" },
      });
      expect((await inChat(await chat())).unconfirmed).toMatchObject([
        { botId: identity.botId, computerId },
      ]);
      expect(await status(a.runId)).toBe("cancelled");
      expect(machine.boot).toBe(boot);
      asked.length = 0;
      await turnOffBurnedStarts(deps(), computerId, true);
      expect(asked).toEqual([
        { command: "freefall_stop", boot, pilotBoot: undefined, force: true },
      ]);
      expect(await readPilot(system, manager(), identity.botId)).toMatchObject({
        unconfirmedComputerId: null,
      });
    });
  });

  it("with Pilot off still stops a run born with Pilot, and changes nothing for any other Stop", async () => {
    const first = await chat();
    await begin(first);
    const boot = machine.boot;
    vi.stubEnv("SECONDFIRE_PILOT", "0");
    asked.length = 0;
    expect(await stop(first, "stop-off")).toEqual({ state: "stopped", commandStarted: false });
    expect(stopsAsked()).toEqual([boot]);
    // Work that was never Pilot work: no record, no call to the computer, no Pilot outcome.
    const plain = await chat();
    await startRun(plain);
    asked.length = 0;
    expect(await stop(plain, "stop-plain")).toBeUndefined();
    expect(await stop(plain)).toBeUndefined();
    expect(asked).toEqual([]);
    const kept = await system.$queryRaw<unknown[]>`
      SELECT 1 FROM secondfire_pilot_stops WHERE thread_id = ${plain}`;
    expect(kept).toEqual([]);
  });

  it("starts the container a Pilot Stop turned off as it is, and never in place of a replaced one", async () => {
    const providerRef = (value: string | null) =>
      runAsSystem("pilot stop container", () =>
        system.computer.update({ where: { id: computerId }, data: { providerRef: value } }),
      );
    await providerRef("container-1");
    try {
      const first = await chat();
      await begin(first);
      const boot = machine.boot;
      expect(await stop(first, "stop-keep")).toEqual({ state: "stopped", commandStarted: false });
      // The next start, of any work, asks for that container and that start as they are.
      asked.length = 0;
      const wake = context("wake");
      await provision(wake)();
      expect(asked).toEqual([
        { command: "provision", pilotBoot: undefined, keep: `container-1 ${boot}` },
      ]);
      expect(wake.pilotKeep).toBeUndefined();
      // That container is gone: nothing starts in its place.
      const gone = async () => {
        throw new Error('sandbox provision failed: 409 {"ok":false,"error":"pilot_computer_gone"}');
      };
      await expect(admitPilotWork(deps(), computerId, context("wake"), gone)).rejects.toThrow(
        "is no longer there",
      );
      // A replacement retired the container: the new one starts the usual way.
      await providerRef(null);
      asked.length = 0;
      await provision(context("replace"))();
      expect(asked).toEqual([{ command: "provision", pilotBoot: undefined }]);
    } finally {
      await providerRef(null);
    }
  });

  it("decides again when the container is no longer on the stopped start, and never blocks for good", async () => {
    const providerRef = (value: string | null) =>
      runAsSystem("pilot stop container", () =>
        system.computer.update({ where: { id: computerId }, data: { providerRef: value } }),
      );
    await providerRef("container-1");
    try {
      const first = await chat();
      await begin(first);
      const a = machine.boot;
      expect(await stop(first, "stop-stale")).toEqual({ state: "stopped", commandStarted: false });
      const stale = (boot: string) =>
        new Error(
          `sandbox provision failed: 409 {"ok":false,"error":"pilot_keep_stale","boot":"${boot}"}`,
        );
      const keeps: Array<string | undefined> = [];
      const ref = { id: "container-1", botId: identity.botId, kind: "docker", providerRef: "c" };
      const burn = (boot: string, proved: boolean) =>
        system.$executeRaw`
          INSERT INTO secondfire_pilot_burned_starts
            (computer_id, boot, space_id, bot_id, user_id, computer, proved_at)
          VALUES (${computerId}, ${boot}, ${identity.spaceId}, ${identity.botId},
            ${identity.userId}, ${JSON.stringify(ref)}::jsonb, ${proved ? new Date() : null})`;
      // A wake still naming A meets a later Stop of B: Stop wins, and nothing starts again.
      const wake = context("wake");
      const lateWake = admitPilotWork(deps(), computerId, wake, async () => {
        keeps.push(wake.pilotKeep);
        if (keeps.length > 1) return ref as ComputerRef;
        await burn("start-b", true);
        throw stale("start-b");
      });
      await expect(lateWake).rejects.toThrow("Press Start again");
      expect(keeps).toEqual([`container-1 ${a}`]);
      // A new wake asks for that start, the same container, as it is.
      keeps.length = 0;
      const again = context("wake-again");
      await admitPilotWork(deps(), computerId, again, async () => {
        keeps.push(again.pilotKeep);
        return ref as ComputerRef;
      });
      expect(keeps).toEqual(["container-1 start-b"]);
      // It started outside this admission since: the usual start, not a refusal for good.
      keeps.length = 0;
      const later = context("later");
      await admitPilotWork(deps(), computerId, later, async () => {
        keeps.push(later.pilotKeep);
        if (keeps.length > 1) return ref as ComputerRef;
        throw stale("start-c");
      });
      expect(keeps).toEqual(["container-1 start-b", undefined]);
      // A run may go on, but a Stop that comes after the container was found started outside
      // admission still has its start asked for as it is, never the usual way.
      keeps.length = 0;
      const live = await startRun(await chat());
      const working = context(live);
      await admitPilotWork(deps(), computerId, working, async () => {
        keeps.push(working.pilotKeep);
        if (keeps.length > 1) return ref as ComputerRef;
        // A start not proved ended yet: turning it off again comes right before the next round.
        await burn("start-d", false);
        machine.onStop = () => burn("start-e", true);
        throw stale("start-c");
      });
      expect(keeps).toEqual(["container-1 start-b", "container-1 start-e"]);
    } finally {
      await providerRef(null);
    }
  });

  it("lets on a run that started after a Stop, and never a run that was stopped", async () => {
    const first = await chat();
    await begin(first);
    const boot = machine.boot;
    expect(await stop(first, "stop-runs")).toEqual({ state: "stopped", commandStarted: false });
    // A message sent after the Stop starts a run that gets the computer.
    const after = await begin(first);
    expect(after.runContext.pilotBoot).toBe(machine.boot);
    expect(after.runContext.pilotBoot).not.toBe(boot);
    // A run already stopped never gets it, and nothing starts for it.
    const stopped = await startRun(await chat());
    await runAsSystem("stop the run", () =>
      system.run.update({ where: { id: stopped }, data: { status: "cancelled" } }),
    );
    asked.length = 0;
    const stoppedContext = context(stopped);
    await expect(
      admitPilotWork(deps(), computerId, stoppedContext, start(stoppedContext)),
    ).rejects.toThrow("This run was stopped");
    expect(asked).toEqual([]);
  });

  it("never starts the computer for a run a Stop cancels while it is let on", async () => {
    const providerRef = (value: string | null) =>
      runAsSystem("pilot stop container", () =>
        system.computer.update({ where: { id: computerId }, data: { providerRef: value } }),
      );
    const ref = { id: "container-1", botId: identity.botId, kind: "docker", providerRef: "c" };
    const unproved = (boot: string) =>
      system.$executeRaw`
        INSERT INTO secondfire_pilot_burned_starts
          (computer_id, boot, space_id, bot_id, user_id, computer)
        VALUES (${computerId}, ${boot}, ${identity.spaceId}, ${identity.botId},
          ${identity.userId}, ${JSON.stringify(ref)}::jsonb)`;
    const cancel = (runId: string) =>
      runAsSystem("stop the run", () =>
        system.run.update({ where: { id: runId }, data: { status: "cancelled" } }),
      );
    await providerRef("container-1");
    try {
      // The run reads as going on; its Stop is confirmed right after, before the next read.
      const first = await startRun(await chat());
      await unproved("start-f");
      machine.onStop = () => cancel(first);
      const firstContext = context(first);
      const provisions = vi.fn(start(firstContext));
      await expect(admitPilotWork(deps(), computerId, firstContext, provisions)).rejects.toThrow(
        "This run was stopped",
      );
      expect(provisions).not.toHaveBeenCalled();
      // Stopped while the computer starts: the run is not let on.
      const second = await startRun(await chat());
      const secondContext = context(second);
      await expect(
        admitPilotWork(deps(), computerId, secondContext, async () => {
          await cancel(second);
          return ref as ComputerRef;
        }),
      ).rejects.toThrow("This run was stopped");
    } finally {
      await providerRef(null);
    }
  });
});
