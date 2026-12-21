import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelThreadRuns, finishThreadStop, stopThreadRuns } from "../../lifecycle/thread-stop.js";
import { PILOT_STOPPED_STARTED_NOTE, PILOT_UNCONFIRMED_NOTE } from "./pilot-stop.js";

type Effect = { id: string; runId: string; kind: string; status: string; result: unknown };
type Where = { runId?: { in: string[] }; kind?: string | { in: string[] }; status?: unknown };
type Row = {
  runId: string;
  spaceId: string;
  stopId: string;
  state: string;
  started: boolean;
  boot: string | null;
};
type Request = { command: string; settleMs?: number };

const listed = (value: unknown, item: string) =>
  value === undefined ||
  (typeof value === "string" ? value === item : (value as { in: string[] }).in.includes(item));
const reply = (started = false, pending = 0, boot = "boot-1") => ({
  ok: true,
  stopped: true,
  started,
  pending,
  boot,
});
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
 * One chat with the Pilot bot (bot-1). Transactions run one at a time, as the thread lock
 * makes them. `answer` plays the supervisor; `leased` says whether the run holds a screen.
 */
function bench({
  answer,
  effects = [],
  leased = true,
}: {
  answer: (request: Request) => Promise<unknown>;
  effects?: Effect[];
  leased?: boolean;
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
  const stops: Row[] = [];
  const notes: string[] = [];
  const grants = ["run-1", "run-other"];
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
    } else if (text.includes("INSERT INTO secondfire_pilot_stops")) {
      const [runId, spaceId, stopId, started] = values as [string, string, string, boolean];
      if (!stops.some((row) => row.runId === runId))
        stops.push({ runId, spaceId, stopId, state: "requested", started, boot: null });
    } else if (text.includes("UPDATE secondfire_pilot_stops")) {
      const [state, started, boot, runId] = values as [string, boolean, string | null, string];
      const row = stops.find((item) => item.runId === runId);
      if (row)
        Object.assign(row, { state, started: row.started || started, boot: row.boot ?? boot });
    }
    return 0;
  });
  const queryRaw = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = sql(strings);
    if (text.includes("NOT EXISTS")) {
      const last = stops.findLast(
        (row) =>
          row.spaceId === values[0] &&
          created
            .slice(created.indexOf(row.runId) + 1)
            .every((id) => stops.some((other) => other.runId === id && other.stopId === row.stopId)),
      );
      return last ? [{ stopId: last.stopId }] : [];
    }
    const request = stops.filter((row) => row.spaceId === values[0] && row.stopId === values[1]);
    if (text.includes("SELECT 1 FROM secondfire_pilot_stops")) return request;
    if (text.includes("FROM secondfire_pilot_stops s"))
      return request.map((row) => ({ ...row, botId: "bot-1" }));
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
      findMany: vi.fn(async () =>
        leased ? [{ computerId: "computer-db-1", botId: "bot-1", runId: "run-1", fence: 1 }] : [],
      ),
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
    computer: {
      findFirst: vi.fn(async () => ({
        homeKey: "bot-1",
        kind: "docker",
        providerRef: "computer-1",
      })),
    },
    computerExecutionLease: { updateMany: vi.fn(async () => ({ count: 1 })) },
  };
  const pageBrowser = vi.fn(async (_computer: unknown, request: Request, _context: unknown) => {
    order.push(request.settleMs ? "settle" : "close");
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
  return {
    stop,
    byMessage,
    start,
    created,
    order,
    grants,
    effects,
    stops,
    notes,
    running,
    tx,
    pageBrowser,
  };
}

describe("Pilot Stop", () => {
  it("cancels the queue and short permissions, then confirms twice with the same supervisor", async () => {
    const effects = [queued("run-1"), queued("run-other")];
    const stop = bench({ answer: async () => reply(), effects });
    expect(await stop.stop()).toEqual({ state: "stopped", commandStarted: false });
    // The gate closes before teardown, while the screen lease still names this run, and
    // the confirmation comes only after it.
    expect(stop.order).toEqual(["close", "cancel", "release", "settle"]);
    expect(stop.pageBrowser.mock.calls[0]?.[2]).toMatchObject({ runId: "run-1" });
    expect(stop.grants).toEqual(["run-other"]);
    expect(effects.map(({ status }) => status)).toEqual(["denied", "approved"]);
    expect(stop.stops).toMatchObject([{ runId: "run-1", state: "stopped", boot: "boot-1" }]);
  });

  it("stays unconfirmed without both replies from one supervisor process with nothing running", async () => {
    for (const answers of [
      [undefined, reply()],
      [reply(), undefined],
      [reply(false, 0, "boot-1"), reply(false, 0, "boot-2")],
      [reply(true, 1), reply(true, 1)],
      [{ ok: true, stopped: true, started: false }, reply()],
    ]) {
      const next = [...answers];
      const stop = bench({
        answer: async () => {
          const value = next.shift();
          if (!value) throw new Error("Computer unreachable");
          return value;
        },
      });
      expect((await stop.stop())?.state).toBe("unconfirmed");
      expect(stop.stops[0]?.state).toBe("unconfirmed");
    }
  });

  it("asks the bot's computer even when the run holds no screen", async () => {
    const silent = bench({ leased: false, answer: unreachable });
    expect(await silent.stop()).toEqual({ state: "unconfirmed", commandStarted: false });
    expect(silent.order).toEqual(["close", "settle"]);

    const answered = bench({ leased: false, answer: async () => reply() });
    expect(await answered.stop()).toEqual({ state: "stopped", commandStarted: false });
  });

  it("reports a command already sent, and a device command as unconfirmed", async () => {
    const pressing = bench({
      answer: async () => reply(true),
      effects: [queued("run-1", "executing")],
    });
    expect(await pressing.stop()).toEqual({ state: "stopped", commandStarted: true });

    // The person's own device has no supervisor to confirm its command.
    const device = bench({
      answer: async () => reply(),
      effects: [
        queued("run-1", "executing", "user_computer_act"),
        queued("run-1", "approved", "user_computer_act"),
      ],
    });
    expect(await device.stop()).toEqual({ state: "unconfirmed", commandStarted: true });
    expect(device.effects[1]?.status).toBe("denied");
  });

  it("answers the same request again without touching work that started since", async () => {
    let reachable = false;
    const stop = bench({ answer: async () => (reachable ? reply() : unreachable()) });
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
    expect(stop.stops).toMatchObject([{ runId: "run-1", state: "stopped" }]);
  });

  it("answers a second press with the first one's outcome until the chat runs again", async () => {
    let reachable = false;
    const stop = bench({ answer: async () => (reachable ? reply() : unreachable()) });
    expect(await stop.stop()).toMatchObject({ state: "unconfirmed" });
    reachable = true;
    // A new press, without the first one's id: nothing is left to stop, so it asks again.
    expect(await stop.stop()).toEqual({ state: "stopped", commandStarted: false });
    expect(stop.stops).toMatchObject([{ runId: "run-1", state: "stopped" }]);

    // The chat ran something since, so that outcome no longer answers a Stop.
    stop.created.push("run-later");
    expect(await stop.stop()).toBeUndefined();
  });

  it("writes the chat note of a Stop sent as a message only after the computer answers", async () => {
    const stop = bench({
      answer: async () => reply(true),
      effects: [queued("run-1", "executing")],
    });
    expect(await stop.byMessage()).toEqual({ state: "stopped", commandStarted: true });
    expect(stop.order).toEqual(["close", "cancel", "release", "settle", "note"]);
    expect(stop.notes).toEqual([PILOT_STOPPED_STARTED_NOTE]);

    const silent = bench({ answer: unreachable });
    await silent.byMessage();
    expect(silent.notes).toEqual([PILOT_UNCONFIRMED_NOTE]);
  });
});
