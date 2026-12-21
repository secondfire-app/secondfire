import { randomUUID } from "node:crypto";
import { appendFileSync, closeSync, fsyncSync, mkdirSync, openSync, readFileSync } from "node:fs";
import path from "node:path";
import { pollUntil } from "@rakazo/core";
import { parseScreenLeaseId } from "@rakazo/core/node/screen-lease";
import type Docker from "dockerode";
import type { Context, MiddlewareHandler } from "hono";
import { dataDir } from "../context.js";

/**
 * This supervisor process. Stops outlive it on disk, but the commands it started do not
 * show in the next process, so a confirmation needs both replies from one process.
 */
export const SUPERVISOR_BOOT = randomUUID();

const STOPPED_REPLY = { ok: false, stopped: true, error: "freefall_stopped" } as const;
/** How long a stopped command may take to exit before Stop stops waiting for it. */
const EXIT_WAIT_MS = 60_000;

export class PilotStoppedError extends Error {
  constructor() {
    super("freefall_stopped");
  }
}

type Work = {
  readOnly: boolean;
  dispatched: boolean;
  refused: boolean;
  ended: boolean;
  running: number;
  interrupt?: () => void;
};

export type PilotWork = {
  /** Whether the run is still open, without counting this request as sent. */
  open(): boolean;
  /** Right before a command reaches the computer. False once the run is stopped. */
  dispatch(): boolean;
  /** Refused before anything of it reached the computer. */
  unsent(): boolean;
  /** Called when Stop arrives while this request is open. */
  onStop(interrupt: () => void): void;
  /**
   * Keeps the request counted while its command runs, even after the reply has gone. The
   * release waits for that process to exit, not just for its stream to close.
   */
  hold(): (exec?: Docker.Exec) => void;
  end(): void;
};

const keyOf = (computerId: string, runId: string) => `${computerId}\n${runId}`;

async function exited(exec: Docker.Exec) {
  await pollUntil(async () => !(await exec.inspect()).Running, {
    intervalMs: 100,
    timeoutMs: EXIT_WAIT_MS,
    onTimeout: () => false,
  });
}

/**
 * Pilot Stop on the bot computers, kept where the bot cannot write: the supervisor's memory
 * and a file in its data folder, outside every bot's home. A Stop is on disk before Stop
 * answers, so a restart refuses the run too; if the file cannot be read, every run is.
 */
export function createPilotStops(file: string) {
  const stopped = new Map<string, { started: boolean }>();
  let unreadable = false;
  try {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (!line) return;
      try {
        const [computerId, runId, started] = JSON.parse(line) as [string, string, boolean];
        stopped.set(keyOf(computerId, runId), { started });
      } catch {
        // A crash can cut only the last line, and that Stop was never answered.
        if (index < lines.length - 1) unreadable = true;
      }
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") unreadable = true;
  }
  const isStopped = (key: string) => unreadable || stopped.has(key);
  const active = new Map<string, Set<Work>>();
  const settled = new Map<string, Set<() => void>>();

  const pending = (key: string) =>
    [...(active.get(key) ?? [])].filter((work) => work.dispatched && (!work.ended || work.running))
      .length;
  const changed = (key: string) => {
    for (const check of settled.get(key) ?? []) check();
  };
  const remember = (computerId: string, runId: string, started: boolean) => {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const fd = openSync(file, "a", 0o600);
    try {
      appendFileSync(fd, `${JSON.stringify([computerId, runId, started])}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  };

  /** Undefined when the lease's run is stopped on this computer. */
  function admit(computerId: string, lease: string, readOnly = false): PilotWork | undefined {
    const key = keyOf(computerId, parseScreenLeaseId(lease).ownerId);
    if (isStopped(key)) return;
    const work: Work = { readOnly, dispatched: false, refused: false, ended: false, running: 0 };
    const track = () => {
      const works = active.get(key) ?? new Set();
      active.set(key, works);
      works.add(work);
    };
    const release = () => {
      if (!work.ended || work.running) return;
      const works = active.get(key);
      works?.delete(work);
      if (works && !works.size) active.delete(key);
      changed(key);
    };
    const open = () => {
      if (isStopped(key)) work.refused = true;
      return !work.refused;
    };
    track();
    return {
      open,
      dispatch() {
        if (!open()) return false;
        if (!work.readOnly) work.dispatched = true;
        return true;
      },
      unsent: () => work.refused && !work.dispatched,
      onStop(interrupt) {
        work.interrupt = interrupt;
      },
      hold() {
        work.running++;
        track();
        return (exec) => {
          void (exec ? exited(exec) : Promise.resolve()).finally(() => {
            work.running--;
            release();
          });
        };
      },
      end() {
        work.ended = true;
        release();
      },
    };
  }

  /**
   * Refuses every later command of the run and interrupts the open ones. `started` says a
   * command had already reached the computer; `pending` counts those still running.
   */
  async function stop(computerId: string, runId: string, settleMs = 0) {
    const key = keyOf(computerId, runId);
    let record = stopped.get(key);
    if (!record) {
      const works = [...(active.get(key) ?? [])];
      record = { started: works.some((work) => work.dispatched) };
      remember(computerId, runId, record.started);
      stopped.set(key, record);
      for (const work of works) work.interrupt?.();
    }
    if (settleMs > 0 && pending(key)) {
      await new Promise<void>((resolve) => {
        const waiters = settled.get(key) ?? new Set();
        settled.set(key, waiters);
        const done = () => {
          clearTimeout(timer);
          waiters.delete(check);
          if (!waiters.size) settled.delete(key);
          resolve();
        };
        const check = () => {
          if (!pending(key)) done();
        };
        const timer = setTimeout(done, settleMs);
        waiters.add(check);
      });
    }
    return {
      ok: true as const,
      stopped: true as const,
      started: record.started,
      pending: pending(key),
      boot: SUPERVISOR_BOOT,
    };
  }

  return { admit, stop };
}

const pilotStops = createPilotStops(path.join(dataDir, "secondfire-pilot-stops.log"));
export const admitPilotWork = pilotStops.admit;
export const stopPilotRun = pilotStops.stop;

const requests = new WeakMap<Request, PilotWork>();
const READ_ONLY_PAGE_COMMANDS = new Set(["snapshot", "purchase_check"]);

async function readsOnly(c: Context) {
  if (c.req.method === "GET" || c.req.path.endsWith("/observe")) return true;
  if (!c.req.path.endsWith("/browser")) return false;
  const body: unknown = await c.req.json();
  const command = (body as { command?: unknown } | undefined)?.command;
  return typeof command === "string" && READ_ONLY_PAGE_COMMANDS.has(command);
}

export const pilotStopped = (c: Context) => c.json(STOPPED_REPLY, 409);

/**
 * Refuses a stopped run's requests. One that Stop meets while it waits (reading its body,
 * preparing the computer) also ends in 409, since nothing of it reached the computer. Stop's
 * own teardown passes, and Freefall gates each gesture itself.
 */
export const pilotStopGate: MiddlewareHandler = async (c, next) => {
  const lease = c.req.header("x-rakazo-screen-lease-id");
  if (
    !lease ||
    c.req.header("x-rakazo-cancel-run-work") === "1" ||
    c.req.path.endsWith("/freefall")
  )
    return next();
  const work = admitPilotWork(c.req.param("id") ?? "", lease, await readsOnly(c));
  if (!work?.open()) return pilotStopped(c);
  requests.set(c.req.raw, work);
  try {
    await next();
  } finally {
    work.end();
  }
  if (work.unsent()) c.res = pilotStopped(c);
};

/** Right before a request's own action reaches the computer. */
export const dispatchPilot = (request: Request) => requests.get(request)?.dispatch() ?? true;

/**
 * For a container command that is a request's action: it starts only if the run is still
 * open right before Docker starts it, and stays pending until its process has exited.
 */
export function pilotCommand<
  T,
  O extends { pilot?: Request; onExec?: (exec: Docker.Exec) => void },
>(options: O, run: (options: O) => Promise<T>): Promise<T> {
  const work = options.pilot && requests.get(options.pilot);
  if (!work) return run(options);
  if (!work.open()) return Promise.reject(new PilotStoppedError());
  const release = work.hold();
  let started: Docker.Exec | undefined;
  return run({
    ...options,
    onExec(exec: Docker.Exec) {
      if (!work.dispatch()) throw new PilotStoppedError();
      started = exec;
      options.onExec?.(exec);
    },
  }).finally(() => release(started));
}
