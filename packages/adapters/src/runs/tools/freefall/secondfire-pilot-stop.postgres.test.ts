import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import type {
  AdapterContext,
  ComputerRef,
  JobPublisher,
  PageBrowserCommand,
  SandboxProvider,
} from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import { BACKGROUND_HELPER_TRIGGER } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import type { Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  asSystem,
  createDb,
  freefallAccess,
  provisionMessagingIdentity,
  readChatPilot,
  readPilot,
  revokeOrganizationMember,
  runAsSystem,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { stopRunningComputers } from "../../../computers/computer-shutdown.js";
import { USER_COMPUTER_ACT_TOOL } from "../../../computers/host/user-computer-tools.js";
import { LocalAgentHomeStore } from "../../../storage/home.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { ExecutorDeps } from "../../executor/executor-deps.js";
import { claimRunAttempt, findContinuableRun } from "../../lifecycle/run-attempt.js";
import { cancelThreadRuns, finishThreadStop, stopThreadRuns } from "../../lifecycle/thread-stop.js";
import { privateRun } from "./computer-access.js";
import { admitPilotWork, pilotStopTouched, turnOffBurnedStarts } from "./pilot-admission.js";
import { findPilotStop, pilotComputer } from "./pilot-stop.js";
import { pilotStopNote } from "./pilot-stop-note.js";
import { stopGuestPilot, switchPilot } from "./pilot-switch.js";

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
  const address = `pilot-stop-${randomUUID()}@secondfire.test`;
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
    beside?: true;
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
      ...(context.pilotBeside && { beside: true }),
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
  const deps = () => ({
    prisma: system,
    sandbox,
    events: events as unknown as ThreadEvents,
    secretStore: { load: async (value: string) => value },
    scripted: true,
  });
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
  type RunFields = Partial<Prisma.RunUncheckedCreateInput>;
  const startRun = (threadId: string, fields: RunFields = {}) =>
    runAsSystem("pilot stop run", async () => {
      const { spaceId, botId } = identity;
      const scope = { spaceId, userId: fields.userId ?? identity.userId, botId, threadId };
      const run = await system.run.create({
        data: { ...scope, prompt: "Prova", status: "running", trigger: "user", ...fields },
      });
      return run.id;
    });
  /** A worker takes the queued run and starts it, as it does for every run. */
  const claim = async (runId: string) => {
    const executor = { ...deps(), jobs: {} } as unknown as ExecutorDeps;
    const run = await findContinuableRun(executor, () => undefined, runId);
    return run && claimRunAttempt(executor, run, "worker");
  };
  /** A run that starts now, before it uses any computer. */
  const born = async (threadId: string, fields: RunFields = {}) => {
    const runId = await startRun(threadId, { status: "queued", ...fields });
    expect(await claim(runId)).toBeDefined();
    return runId;
  };
  const begin = async (threadId: string, userId = identity.userId) => {
    const runId = await startRun(threadId, { userId });
    const runContext = { ...context(runId), userId };
    const run = { ...identity, id: runId, threadId, userId };
    await freefallAccess.beginPilotRun(system, run);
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
  const listed = () =>
    vi.stubEnv(
      "SECONDFIRE_FREEFALL_BOTS",
      JSON.stringify([{ spaceId: identity.spaceId, botId: identity.botId }]),
    );
  beforeEach(() => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
    listed();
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

  it("has a Stop look for Pilot's own computer only when a job had one beside that start", async () => {
    const stops = async (browser?: object) => {
      asked.length = 0;
      const threadId = await chat();
      const { runId } = await begin(threadId);
      if (browser)
        await system.$executeRaw`
          UPDATE secondfire_pilot_runs SET browser = ${JSON.stringify(browser)}::jsonb
          WHERE run_id = ${runId}`;
      expect(await stop(threadId)).toMatchObject({ state: "stopped" });
      const looks = asked.filter(({ command }) => command === "freefall_stop");
      expect(looks.length).toBeGreaterThan(0);
      return [...new Set(looks.map(({ beside }) => beside))];
    };
    expect(await stops()).toEqual([undefined]);
    // Also when nobody heard which computer it got.
    expect(await stops({ job: "job" })).toEqual([true]);
    expect(await stops()).toEqual([undefined]);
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

  it("takes no run of a listed bot for a Pilot run because it started its computer", async () => {
    const { runId, run } = await begin(await chat());
    // Its start is recorded, so that Stop reaches it, and nobody was asked about its models.
    expect(await recorded(runId)).toBe(machine.boot);
    expect(await freefallAccess.beganWithPilot(system, run)).toBe(false);
    const helper = await born(await chat(), {
      trigger: BACKGROUND_HELPER_TRIGGER,
      delegatedFromRunId: runId,
    });
    expect(await freefallAccess.beganWithPilot(system, { id: helper })).toBe(false);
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

  it("stops only the job shown on Home, even after the chat starts another job", async () => {
    const threadId = await chat();
    const target = { kind: "bot" as const, botId: identity.botId, threadId };
    const old = await startRun(threadId);
    const current = await startRun(threadId);
    const elsewhere = await startRun(await chat());
    const status = async (id: string) =>
      (await system.run.findUniqueOrThrow({ where: { id } })).status;
    const stopOne = (runId: string, onlyUserId?: string) =>
      stopThreadRuns(deps(), actor(), { ...target, onlyUserId }, { runId }, randomUUID());

    await stopOne(elsewhere);
    await stopOne(current, randomUUID());
    expect(await status(elsewhere)).toBe("running");
    expect(await status(current)).toBe("running");
    await stopOne(old);
    expect(await status(old)).toBe("cancelled");
    await stopOne(old);
    expect(await status(current)).toBe("running");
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
    listed();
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
    const set = (on: boolean) => switchPilot(deps(), manager(), { botId: identity.botId, on: on });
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

    /** Another member of the space, who may use the shared bot and does not own it. */
    const member = async () => {
      const { spaceId } = identity;
      const id = randomUUID();
      const { organizationId } = await system.space.findUniqueOrThrow({ where: { id: spaceId } });
      await runAsSystem("add a member", async () => {
        await system.user.create({
          data: { id, name: "Prova", email: `${id}@secondfire.test`, emailVerified: true },
        });
        // Joining the organization also adds them to its default Space, this one.
        const at = { id: randomUUID(), organizationId, userId: id, createdAt: new Date() };
        await system.member.create({ data: { ...at, role: "member" } });
      });
      return id;
    };

    it("stops every Pilot run of the bot as it is turned off, and says so in each chat", async () => {
      // Work that started before Pilot was turned on.
      const other = await chat();
      const waiting = await startRun(other, { startedAt: new Date() });
      expect(await set(true)).toMatchObject({ on: true, working: false });
      const [first, second] = [await chat(), await chat()];
      const a = await begin(first);
      const b = await begin(second);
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
    });

    it("rules and stops a run another member started on the shared bot", async () => {
      await set(true);
      const userId = await member();
      const threadId = await chat();
      const b = await begin(threadId, userId);
      const boot = machine.boot;
      // The bot's computer decides, not who wrote: the run is registered on its start.
      expect(boot).toBeDefined();
      expect(await recorded(b.runId)).toBe(boot);
      const stored = await system.computer.findUniqueOrThrow({ where: { id: computerId } });
      const ctx = {
        deps: { prisma: system },
        run: b.run,
        computer: { stored, mode: "dedicated", kind: "docker" },
      } as unknown as RunContext;
      expect(await privateRun(ctx)).toBe(true);
      expect(await stop(threadId)).toEqual({ state: "stopped", commandStarted: false });
      expect(await status(b.runId)).toBe("cancelled");
      expect(stopsAsked()).toEqual([boot]);
      expect(machine.boot).toBeUndefined();
      // Turning Pilot off stops it too.
      const c = await begin(await chat(), userId);
      expect(await set(false)).toMatchObject({ stop: { state: "stopped" }, working: false });
      expect(await status(c.runId)).toBe("cancelled");
      expect(machine.boot).toBeUndefined();
    });

    it("stops all work that started with Pilot, its helpers and what waits, before any uses the computer", async () => {
      await set(true);
      const threadId = await chat();
      const parent = await born(threadId);
      expect(await inChat(threadId)).toMatchObject({ working: true });
      const message = await runAsSystem("a helper's card", () =>
        system.message.create({
          data: { threadId, seq: 0, role: "assistant", blocks: [], botId: identity.botId },
        }),
      );
      const helper = await born(await chat(), {
        trigger: BACKGROUND_HELPER_TRIGGER,
        sourceMessageId: message.id,
        delegatedFromRunId: parent,
      });
      const queued = await startRun(await chat(), { status: "queued" });
      await runAsSystem("a message for the running turn", () =>
        system.steeringMessage.create({
          data: { messageId: message.id, botId: identity.botId, userId: identity.userId },
        }),
      );
      expect(await set(false)).toMatchObject({ on: false, working: false });
      expect([await status(parent), await status(helper), await status(queued)]).toEqual([
        "cancelled",
        "cancelled",
        "cancelled",
      ]);
      expect(await system.steeringMessage.count({ where: { messageId: message.id } })).toBe(0);
      expect(await notes(threadId)).toHaveLength(1);
      // Work the person starts afterwards is ordinary.
      const later = await born(await chat());
      const run = { ...identity, id: later };
      expect(await freefallAccess.underPilot(system, run)).toBe(false);
      await set(false);
      expect(await status(later)).toBe("running");
    });

    it("never lets a run that started with Pilot go on with the bot's normal tools", async () => {
      await set(true);
      const runId = await born(await chat());
      const run = { ...identity, id: runId };
      // Whoever turned Pilot on left the space, which removes the choice without a switch.
      await system.$executeRaw`
        DELETE FROM secondfire_pilot_bots WHERE bot_id = ${identity.botId}`;
      expect(await freefallAccess.underPilot(system, run)).toBe(true);
      expect(await freefallAccess.pilotOn(system, run)).toBe(false);
      // Its helper starts under the same rules.
      const helper = await born(await chat(), {
        trigger: BACKGROUND_HELPER_TRIGGER,
        delegatedFromRunId: runId,
      });
      expect(await freefallAccess.underPilot(system, { ...identity, id: helper })).toBe(true);
      // Nor when the installation stops offering Pilot.
      vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "0");
      expect(await freefallAccess.underPilot(system, run)).toBe(true);
      expect(freefallAccess.knownUnderPilot(run)).toBe(true);
      const runContext = context(runId);
      const work = pilotComputer(deps(), run, computerId, runContext, provision(runContext));
      await expect(work).rejects.toThrow("Pilot was turned off");
      vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
      expect(await set(false)).toMatchObject({ working: false });
      expect([await status(runId), await status(helper)]).toEqual(["cancelled", "cancelled"]);
    });

    it("gives guests no Pilot, and takes it from a member who becomes one", async () => {
      const guest = await member();
      const own = (userId: string) =>
        runAsSystem("give the bot to someone else", async () => {
          await system.bot.update({ where: { id: identity.botId }, data: { userId } });
          await system.computer.update({ where: { id: computerId }, data: { userId } });
        });
      const asGuest = { spaceId: identity.spaceId, userId: guest };
      const { organizationId } = await system.space.findUniqueOrThrow({
        where: { id: identity.spaceId },
      });
      const role = (value: string) =>
        system.member.updateMany({
          where: { organizationId, userId: guest },
          data: { role: value },
        });
      await own(guest);
      try {
        await switchPilot(deps(), asGuest, { botId: identity.botId, on: true });
        const a = await begin(await chat(), guest);
        // The role alone already ends Pilot: its work can no longer use the computer.
        await role("guest");
        expect(await freefallAccess.pilotOn(system, a.run)).toBe(false);
        expect(await freefallAccess.underPilot(system, a.run)).toBe(true);
        expect(await freefallAccess.underPilot(system, { ...identity })).toBe(false);
        await role("member");
        const removal = { organizationId, userId: identity.userId, memberUserId: guest };
        await runAsSystem("remove the member", () => revokeOrganizationMember(system, removal));
        // Even should stopping the work fail, being a member again does not turn it back on.
        await role("member");
        expect(await freefallAccess.pilotOn(system, a.run)).toBe(false);
        await role("guest");
        await stopGuestPilot(deps(), removal);
        expect(await status(a.runId)).toBe("cancelled");
        expect(machine.boot).toBeUndefined();
        // Nobody turns it on for a guest's bot, the guest included; off always works.
        for (const who of [asGuest, manager()])
          await expect(
            switchPilot(deps(), who, { botId: identity.botId, on: true }),
          ).rejects.toThrow("guests");
        expect(await readPilot(system, asGuest, identity.botId)).toMatchObject({
          admitted: false,
          on: false,
        });
        expect(
          await switchPilot(deps(), asGuest, { botId: identity.botId, on: false }),
        ).toMatchObject({
          on: false,
        });
        // A member again finds Pilot off.
        await role("member");
        expect(await readPilot(system, asGuest, identity.botId)).toMatchObject({
          admitted: true,
          on: false,
        });
      } finally {
        await own(identity.userId);
      }
    });

    it("starts no computer for someone who became a guest once their run began", async () => {
      await set(true);
      const userId = await member();
      const runId = await born(await chat(), { userId });
      const run = { ...identity, id: runId, userId };
      const runContext = { ...context(runId), userId };
      await system.member.updateMany({ where: { userId }, data: { role: "guest" } });
      // Its place on the list, for trials, gives it nothing back.
      listed();
      const work = pilotComputer(deps(), run, computerId, runContext, provision(runContext));
      await expect(work).rejects.toThrow("Pilot was turned off");
      expect(await recorded(runId)).toBe("");
    });

    it("never begins a Pilot run unseen while Pilot is being turned off", async () => {
      await set(true);
      const runId = await startRun(await chat());
      const runContext = context(runId);
      const run = { ...identity, id: runId };
      await freefallAccess.beginPilotRun(system, run);
      const starting = pilotComputer(deps(), run, computerId, runContext, async () => {
        const computer = await provision(runContext)();
        expect((await set(false)).stop).toBeUndefined();
        return computer;
      });
      await expect(starting).rejects.toThrow("Pilot was turned off while this task was starting");
      // It was stopped before it had a computer.
      expect(await recorded(runId)).toBe("");
      expect(await status(runId)).toBe("cancelled");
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

  it.each([
    ["confirmed", true],
    ["not confirmed", false],
  ] as const)(
    "leaves a Stop that was %s as it is when the worker shuts down, and starts the same container after",
    async (_name, confirmed) => {
      const update = (data: Prisma.ComputerUncheckedUpdateInput) =>
        runAsSystem("pilot stop container", () =>
          system.computer.update({ where: { id: computerId }, data }),
        );
      const running = { state: "running", runningSince: new Date(Date.now() - 60_000) };
      await update({ providerRef: "container-1", ...running });
      try {
        const first = await chat();
        await begin(first);
        const boot = machine.boot;
        machine.answers = confirmed;
        await stop(first);
        const proof = async () =>
          (
            await system.$queryRaw<Array<{ proved: boolean }>>`
              SELECT proved_at IS NOT NULL AS proved FROM secondfire_pilot_burned_starts
              WHERE computer_id = ${computerId} AND boot = ${boot}`
          )[0]?.proved;
        expect(await proof()).toBe(confirmed);
        // The row still says running after a Pilot Stop, so the shutdown takes this computer too.
        const container = {
          pageBrowser,
          provision: vi.fn(),
          execute: vi.fn(),
          isRunning: async () => machine.boot !== undefined,
          stop: vi.fn(async () => {
            machine.boot = undefined;
          }),
        };
        // Only this test's computer: other tests share the database.
        const computers = new Proxy(system.computer, {
          get: (target, key) =>
            key === "findMany"
              ? (args: Prisma.ComputerFindManyArgs) =>
                  target.findMany({ ...args, where: { AND: [args.where!, { id: computerId }] } })
              : Reflect.get(target, key),
        });
        const prisma = new Proxy(system, {
          get: (target, key) => (key === "computer" ? computers : Reflect.get(target, key)),
        });
        asked.length = 0;
        await runAsSystem("worker shutdown", () =>
          stopRunningComputers({
            prisma,
            sandbox: container as unknown as SandboxProvider,
            home: new LocalAgentHomeStore(tmpdir()),
            jobs: { enqueue: vi.fn(), cancel: vi.fn() } as unknown as JobPublisher,
            events: { ...events, append: vi.fn() } as unknown as ThreadEvents,
          }),
        );
        const row = { state: "suspended", providerRef: "container-1", runningSince: null };
        expect(
          await runAsSystem("read the computer", () =>
            system.computer.findUniqueOrThrow({ where: { id: computerId } }),
          ),
        ).toMatchObject(row);
        expect(container.stop).toHaveBeenCalledOnce();
        // Nothing started or proved it, and no quick reuse may skip that start.
        expect(container.provision).not.toHaveBeenCalled();
        expect(asked).toEqual([]);
        expect(await proof()).toBe(confirmed);
        expect(await pilotStopTouched(system, computerId)).toBe(true);
        // The next worker settles the Stop first, then starts that container as it is.
        machine.answers = true;
        await provision(context("wake"))();
        expect(asked).toEqual([
          ...(confirmed ? [] : [{ command: "freefall_stop", boot, pilotBoot: undefined }]),
          { command: "provision", pilotBoot: undefined, keep: `container-1 ${boot}` },
        ]);
        expect(await proof()).toBe(true);
      } finally {
        await update({ providerRef: null, state: "stopped", runningSince: null });
      }
    },
  );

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

  it("tells how a Stop ended whose answer was lost, and stops nothing for one that never arrived", async () => {
    const first = await chat();
    await begin(first);
    await stop(first, "stop-lost");
    // Work the person started since.
    const { runId } = await begin(first);
    const find = (stopId: string, threadId = first) =>
      findPilotStop(deps(), actor(), threadId, stopId);
    expect(await find("stop-lost")).toEqual({ state: "stopped", commandStarted: false });
    expect(await find("stop-never-sent")).toBeNull();
    expect(await find("stop-lost", await chat())).toBeNull();
    const run = await runAsSystem("read the run", () =>
      system.run.findUniqueOrThrow({ where: { id: runId } }),
    );
    expect(run.status).toBe("running");
    await stop(first);
  });

  it("offers no restart where everyone uses a computer of their own", async () => {
    const mode = (conversationMode: "shared" | "private") =>
      runAsSystem("change conversations", () =>
        system.bot.update({ where: { id: identity.botId }, data: { conversationMode } }),
      );
    const unconfirmed = async () => {
      const seen = await readChatPilot(system, {
        spaceId: identity.spaceId,
        threadId: first,
        botIds: [identity.botId],
      });
      return seen.unconfirmed.map((item) => item.computerId);
    };
    const first = await chat();
    await begin(first);
    machine.answers = false;
    await stop(first, "stop-private");
    try {
      expect(await unconfirmed()).toEqual([computerId]);
      await mode("private");
      expect(await unconfirmed()).toEqual([]);
    } finally {
      await mode("shared");
      machine.answers = true;
      await stop(first, "stop-private");
    }
  });

  it("writes what Stop did in the language of the person who pressed it", async () => {
    const speak = (locale: string | null) =>
      runAsSystem("change language", () =>
        system.user.update({ where: { id: identity.userId }, data: { locale } }),
      );
    const outcome = { state: "stopped", commandStarted: true } as const;
    try {
      await speak("it");
      const note = await pilotStopNote(system, identity.userId, outcome);
      expect(note).toMatch(/controlla/i);
      await speak(null);
      expect(await pilotStopNote(system, identity.userId, outcome)).toMatch(/^Stopped\./);
    } finally {
      await speak(null);
    }
  });
});
