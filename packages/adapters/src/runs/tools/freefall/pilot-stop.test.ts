import { deferred } from "@rakazo/core/test-async";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelThreadRuns, finishThreadStop, stopThreadRuns } from "../../lifecycle/thread-stop.js";
import {
  PILOT_STOPPED_STARTED_NOTE,
  PILOT_UNCONFIRMED_NOTE,
  registerPilotRun,
} from "./pilot-stop.js";

type Effect = { id: string; runId: string; kind: string; status: string; result: unknown };
type Where = { runId?: { in: string[] }; kind?: string | { in: string[] }; status?: unknown };
type Request = { threadId: string; stopId: string; spaceId: string };
type Row = {
  threadId: string;
  stopId: string;
  runId: string;
  computerId: string;
  spaceId: string;
  state: string;
  started: boolean;
  device: boolean;
};
type Registered = {
  runId: string;
  userId: string;
  computerId: string;
  computer: unknown;
  boot: string;
};
type Asked = { command: string; boot?: string };

const COMPUTER = { id: "computer-1", botId: "bot-1", kind: "docker", providerRef: "computer-1" };
const listed = (value: unknown, item: string) =>
  value === undefined ||
  (typeof value === "string" ? value === item : (value as { in: string[] }).in.includes(item));
const stopped = { ok: true, stopped: true };
const queued = (runId: string, status = "approved", kind = "browser_act"): Effect => ({
  id: `${runId}-${kind}-${status}`,
  runId,
  kind,
  status,
  result: null,
});
const unreachable = async () => {
  throw new Error("Computer unreachable");
};

afterEach(() => {
  vi.unstubAllEnvs();
});

/**
 * One chat with the Pilot bot (bot-1) on its private computer. Transactions run one at a
 * time, as the thread lock makes them. `answer` plays the supervisor's Stop.
 */
function bench({
  answer,
  effects = [],
}: {
  answer: (request: Asked) => Promise<unknown>;
  effects?: Effect[];
}) {
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
  vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", JSON.stringify([{ spaceId: "space-1", botId: "bot-1" }]));
  const order: string[] = [];
  const running = ["run-1"];
  const created = ["run-1"];
  const start = (runId: string) => {
    running.push(runId);
    created.push(runId);
  };
  const computer = { shared: false };
  const requests: Request[] = [];
  const stops: Row[] = [];
  const pilotRuns: Registered[] = [];
  const notes: string[] = [];
  const grants = ["run-1", "run-other"];
  const written = deferred();
  let seq = 0;
  const matches = (effect: Effect, where: Where) =>
    (!where.runId || where.runId.in.includes(effect.runId)) &&
    listed(where.kind, effect.kind) &&
    listed(where.status, effect.status);
  const sql = (strings: TemplateStringsArray) => strings.join("?");
  const executeRaw = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = sql(strings);
    if (text.includes("DELETE FROM secondfire_freefall_temporary")) {
      const ids = values[0] as string[];
      grants.splice(0, grants.length, ...grants.filter((id) => !ids.includes(id)));
    } else if (text.includes("INSERT INTO secondfire_pilot_runs")) {
      const [runId, , userId, , computerId, ref, boot] = values as string[];
      if (!pilotRuns.some((row) => row.runId === runId))
        pilotRuns.push({
          runId: runId!,
          userId: userId!,
          computerId: computerId!,
          computer: JSON.parse(ref!),
          boot: boot!,
        });
    } else if (text.includes("INSERT INTO secondfire_pilot_stops ")) {
      const [threadId, stopId, spaceId] = values as string[];
      if (!requests.some((row) => row.threadId === threadId && row.stopId === stopId))
        requests.push({ threadId: threadId!, stopId: stopId!, spaceId: spaceId! });
    } else if (text.includes("INSERT INTO secondfire_pilot_stop_runs")) {
      const [threadId, stopId, runId, computerId, spaceId, started, device] = values as [
        string,
        string,
        string,
        string,
        string,
        boolean,
        boolean,
      ];
      if (!stops.some((row) => row.runId === runId && row.computerId === computerId))
        stops.push({
          threadId,
          stopId,
          runId,
          computerId,
          spaceId,
          state: "requested",
          started,
          device,
        });
    } else if (text.includes("UPDATE secondfire_pilot_stop_runs")) {
      const [state, runId, computerId] = values as string[];
      const row = stops.find(
        (item) => item.runId === runId && item.computerId === computerId && !item.device,
      );
      // Plays the statement as written: only a guarded update keeps a recorded confirmation.
      const kept =
        text.includes("CASE WHEN state = 'stopped' THEN state") && row?.state === "stopped";
      if (row) row.state = kept ? row.state : state!;
      if (state === "stopped") written.resolve();
    }
    return 0;
  });
  const queryRaw = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = sql(strings);
    if (text.includes("SELECT 1 FROM runs WHERE"))
      return running.includes(values[0] as string) ? [1] : [];
    if (text.includes("SELECT boot FROM secondfire_pilot_runs"))
      return pilotRuns.filter((row) => row.runId === values[0]);
    if (text.includes("FROM secondfire_pilot_runs WHERE run_id = ANY"))
      return pilotRuns.filter((row) => (values[0] as string[]).includes(row.runId));
    if (text.includes("NOT EXISTS")) {
      const last = stops.findLast(
        (row) =>
          row.spaceId === values[0] &&
          row.threadId === values[1] &&
          created
            .slice(created.indexOf(row.runId) + 1)
            .every((id) =>
              stops.some((other) => other.runId === id && other.stopId === row.stopId),
            ),
      );
      return last ? [{ stopId: last.stopId }] : [];
    }
    if (text.includes("SELECT 1 FROM secondfire_pilot_stops"))
      return requests.filter(
        (row) =>
          row.spaceId === values[0] && row.threadId === values[1] && row.stopId === values[2],
      );
    if (text.includes("FROM secondfire_pilot_stop_runs s"))
      return stops
        .filter(
          (row) =>
            row.spaceId === values[0] && row.threadId === values[1] && row.stopId === values[2],
        )
        .map((row) => {
          const kept = pilotRuns.find(
            (item) => item.runId === row.runId && item.computerId === row.computerId,
          );
          return { ...row, botId: "bot-1", ...kept };
        });
    if (text.includes("FROM secondfire_pilot_stop_runs"))
      return stops.filter((row) => row.threadId === values[0] && row.stopId === values[1]);
    return [];
  });
  const effectModel = {
    deleteMany: vi.fn(async () => ({ count: 0 })),
    updateMany: vi.fn(async ({ where, data }: { where: Where; data: Partial<Effect> }) => {
      const hit = effects.filter((effect) => matches(effect, where));
      for (const effect of hit) Object.assign(effect, data);
      return { count: hit.length };
    }),
    findMany: vi.fn(async ({ where }: { where: Where }) =>
      effects.filter((effect) => matches(effect, where)),
    ),
  };
  // A private computer of bot-1 alone, unless another bot can use it by now.
  const privateComputer = vi.fn(async ({ where }: { where: { id: string; homeKey: string } }) =>
    !computer.shared && where.id === "computer-db-1" && where.homeKey === "bot-1"
      ? { id: where.id }
      : null,
  );
  const tx = {
    $queryRaw: queryRaw,
    $executeRaw: executeRaw,
    run: {
      updateManyAndReturn: vi.fn(async () =>
        running.splice(0).map((id) => ({
          id,
          taskId: null,
          botId: "bot-1",
          userId: "user-1",
          spaceId: "space-1",
          threadId: "thread-1",
          trigger: "user",
          sourceMessageId: null,
          routineId: null,
          routine: null,
        })),
      ),
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => ({ status: "cancelled" })),
    },
    externalEffect: effectModel,
    message: {
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: { blocks: Array<{ text: string }> } }) => {
        order.push("note");
        notes.push(data.blocks[0]?.text ?? "");
        return { id: `message-${notes.length}` };
      }),
    },
    secret: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    steeringMessage: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    computerExecutionLease: {
      findMany: vi.fn(async () => [
        { computerId: "computer-db-1", botId: "bot-1", runId: "run-1", fence: 1 },
      ]),
    },
    computer: {
      findMany: vi.fn(async () => [
        { id: "computer-db-1", homeKey: "bot-1", kind: "docker", providerRef: "computer-1" },
      ]),
    },
    thread: { update: vi.fn(async () => ({ nextEventSeq: ++seq, nextMessageSeq: seq })) },
    event: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  };
  let queue = Promise.resolve<unknown>(undefined);
  const prisma = {
    $transaction: vi.fn((callback: (client: typeof tx) => Promise<unknown>) => {
      const result = queue.then(() => callback(tx));
      queue = result.catch(() => undefined);
      return result;
    }),
    $executeRaw: executeRaw,
    $queryRaw: queryRaw,
    externalEffect: effectModel,
    computer: { findUnique: privateComputer },
    computerExecutionLease: { updateMany: vi.fn(async () => ({ count: 1 })) },
  };
  const pageBrowser = vi.fn(async (_computer: unknown, request: Asked, _context: unknown) => {
    if (request.command === "freefall_boot") return { ok: true, boot: "boot-1" };
    order.push("stop");
    return answer(request);
  });
  const sandbox = {
    pageBrowser,
    execute: async function* () {
      order.push("cancel");
      yield { type: "exit" as const, code: 0 };
    },
    releaseScreen: vi.fn(async () => {
      order.push("release");
    }),
  };
  const deps = {
    prisma: prisma as never,
    sandbox: sandbox as never,
    events: { notify: vi.fn(async () => undefined) } as never,
  };
  const actor = { spaceId: "space-1", userId: "user-1" } as never;
  const target = { kind: "bot" as const, botId: "bot-1", threadId: "thread-1" };
  const stop = (stopId?: string) => stopThreadRuns(deps, actor, target, undefined, stopId);
  const byMessage = async () => {
    const cancelled = await prisma.$transaction((client) =>
      cancelThreadRuns(actor, target, { botId: "bot-1" })(client as never),
    );
    return finishThreadStop(deps, actor, target, cancelled as never);
  };
  /** The run's first use of its computer. */
  const register = async (runId = "run-1") => {
    const context = { operationId: "run", traceId: "run", spaceId: "space-1", userId: "user-1" };
    const run = { id: runId, spaceId: "space-1", userId: "user-1", botId: "bot-1" };
    await registerPilotRun(deps as never, run, "computer-db-1", COMPUTER, context as never);
    return context as { pilotBoot?: string };
  };
  return {
    stop,
    byMessage,
    register,
    start,
    created,
    order,
    grants,
    effects,
    requests,
    stops,
    pilotRuns,
    notes,
    computer,
    written: written.promise,
    running,
    tx,
    pageBrowser,
  };
}

const stopsSent = (pageBrowser: ReturnType<typeof bench>["pageBrowser"]) =>
  pageBrowser.mock.calls.filter(([, request]) => request.command === "freefall_stop");

describe("Pilot Stop", () => {
  it("turns off the computer on the start the run began on, and cancels its queue and short permissions", async () => {
    const effects = [queued("run-1"), queued("run-other")];
    const stop = bench({ answer: async () => stopped, effects });
    expect((await stop.register()).pilotBoot).toBe("boot-1");
    expect(await stop.stop()).toEqual({ state: "stopped", commandStarted: false });
    expect(stopsSent(stop.pageBrowser)).toEqual([
      [
        COMPUTER,
        { command: "freefall_stop", boot: "boot-1" },
        expect.objectContaining({ botId: "bot-1" }),
      ],
    ]);
    expect(stop.grants).toEqual(["run-other"]);
    expect(effects.map(({ status }) => status)).toEqual(["denied", "approved"]);
    expect(stop.stops).toMatchObject([
      { runId: "run-1", computerId: "computer-db-1", state: "stopped" },
    ]);
  });

  it("stays unconfirmed without Docker's proof, and the same id asks again without touching later work", async () => {
    let reachable = false;
    const stop = bench({ answer: async () => (reachable ? stopped : unreachable()) });
    await stop.register();
    const stopId = "00000000-0000-4000-8000-000000000001";
    expect(await stop.stop(stopId)).toMatchObject({ state: "unconfirmed" });
    stop.start("run-new");
    reachable = true;
    // The reply was lost; the client sends the same request twice, at once.
    const [first, second] = await Promise.all([stop.stop(stopId), stop.stop(stopId)]);
    expect(first).toEqual({ state: "stopped", commandStarted: false });
    expect(second).toEqual(first);
    expect(stop.running).toEqual(["run-new"]);
    expect(stop.tx.run.updateManyAndReturn).toHaveBeenCalledTimes(1);
    // Asked again on the start the stopped run began on.
    expect(stopsSent(stop.pageBrowser).map(([, request]) => request.boot)).toEqual([
      "boot-1",
      "boot-1",
      "boot-1",
    ]);
  });

  it("never turns off a computer another bot can use", async () => {
    const stop = bench({ answer: async () => stopped });
    await stop.register();
    stop.computer.shared = true;
    expect(await stop.stop()).toEqual({ state: "unconfirmed", commandStarted: false });
    expect(stopsSent(stop.pageBrowser)).toEqual([]);
  });

  it("makes a Pilot run only on a private computer of the bot, never after Stop", async () => {
    const shared = bench({ answer: async () => stopped });
    shared.computer.shared = true;
    expect((await shared.register()).pilotBoot).toBeUndefined();
    expect(shared.pilotRuns).toEqual([]);

    // Stop flipped the run before its computer answered: no start is recorded or used.
    const late = bench({ answer: async () => stopped });
    late.running.splice(0);
    await expect(late.register()).rejects.toThrow("stopped");
    expect(late.pilotRuns).toEqual([]);
  });

  it("keeps a run that started as Pilot one after the bot left the list", async () => {
    const stop = bench({ answer: async () => stopped });
    await stop.register();
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    expect(await stop.stop()).toEqual({ state: "stopped", commandStarted: false });
    expect(stopsSent(stop.pageBrowser)).toHaveLength(1);
  });

  it("leaves a bot outside the list untouched", async () => {
    const stop = bench({ answer: async () => stopped });
    vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", "[]");
    expect((await stop.register()).pilotBoot).toBeUndefined();
    expect(await stop.stop()).toBeUndefined();
    expect(stop.pageBrowser).not.toHaveBeenCalled();
    expect(stop.requests).toEqual([]);
  });

  it("answers an empty Stop with its id, again and again, without stopping a later run", async () => {
    const stop = bench({ answer: async () => stopped });
    stop.running.splice(0);
    const stopId = "00000000-0000-4000-8000-000000000002";
    expect(await stop.stop(stopId)).toEqual({ state: "nothing", commandStarted: false });
    expect(stop.requests).toEqual([{ threadId: "thread-1", stopId, spaceId: "space-1" }]);
    stop.start("run-new");
    expect(await stop.stop(stopId)).toEqual({ state: "nothing", commandStarted: false });
    expect(stop.running).toEqual(["run-new"]);
    expect(stop.tx.run.updateManyAndReturn).toHaveBeenCalledTimes(1);
  });

  it("reports a command already sent, and a device command as unconfirmed", async () => {
    const pressing = bench({
      answer: async () => stopped,
      effects: [queued("run-1", "executing")],
    });
    await pressing.register();
    expect(await pressing.stop()).toEqual({ state: "stopped", commandStarted: true });

    // The person's own device has no supervisor to confirm its command.
    const device = bench({
      answer: async () => stopped,
      effects: [
        queued("run-1", "executing", "user_computer_act"),
        queued("run-1", "approved", "user_computer_act"),
      ],
    });
    expect(await device.stop()).toEqual({ state: "unconfirmed", commandStarted: true });
    expect(device.effects[1]?.status).toBe("denied");
    expect(device.pageBrowser).not.toHaveBeenCalled();
  });

  it("keeps a confirmation when an unconfirmed reply for the same request lands after it", async () => {
    let asked = 0;
    const stop = bench({
      answer: async () => {
        asked += 1;
        if (asked === 1) return unreachable();
        if (asked === 2) return stopped;
        await stop.written;
        return unreachable();
      },
    });
    await stop.register();
    const stopId = "00000000-0000-4000-8000-000000000003";
    expect(await stop.stop(stopId)).toMatchObject({ state: "unconfirmed" });
    const answers = await Promise.all([stop.stop(stopId), stop.stop(stopId)]);
    expect(asked).toBe(3);
    expect(answers).toEqual([
      { state: "stopped", commandStarted: false },
      { state: "stopped", commandStarted: false },
    ]);
  });

  it("answers a second press without an id with the first one's outcome until the chat runs again", async () => {
    let reachable = false;
    const stop = bench({ answer: async () => (reachable ? stopped : unreachable()) });
    await stop.register();
    expect(await stop.stop()).toMatchObject({ state: "unconfirmed" });
    reachable = true;
    expect(await stop.stop()).toEqual({ state: "stopped", commandStarted: false });
    // A request with its own id never inherits it.
    expect(await stop.stop("00000000-0000-4000-8000-000000000005")).toMatchObject({
      state: "nothing",
    });
    // The chat ran something since, so that outcome no longer answers a Stop.
    stop.created.push("run-later");
    expect(await stop.stop()).toBeUndefined();
  });

  it("still knows a request after the lab is turned off", async () => {
    const stop = bench({ answer: async () => stopped });
    await stop.register();
    const stopId = "00000000-0000-4000-8000-000000000006";
    expect(await stop.stop(stopId)).toMatchObject({ state: "stopped" });
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "0");
    stop.start("run-new");
    await stop.stop(stopId);
    expect(stop.running).toEqual(["run-new"]);
    expect(stop.tx.run.updateManyAndReturn).toHaveBeenCalledTimes(1);
  });

  it("writes the chat note of a Stop sent as a message only after the computer answers", async () => {
    const stop = bench({ answer: async () => stopped, effects: [queued("run-1", "executing")] });
    await stop.register();
    expect(await stop.byMessage()).toEqual({ state: "stopped", commandStarted: true });
    expect(stop.order.at(-1)).toBe("note");
    expect(stop.notes).toEqual([PILOT_STOPPED_STARTED_NOTE]);

    const silent = bench({ answer: unreachable });
    await silent.register();
    await silent.byMessage();
    expect(silent.notes).toEqual([PILOT_UNCONFIRMED_NOTE]);
  });
});
