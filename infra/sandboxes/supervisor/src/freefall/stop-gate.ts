import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
} from "node:fs";
import path from "node:path";
import { pollUntil } from "@rakazo/core";
import { parseScreenLeaseId } from "@rakazo/core/node/screen-lease";
import type Docker from "dockerode";
import type { Context, MiddlewareHandler } from "hono";
import { dataDir, docker } from "../context.js";
import { isComputerControlUnavailable } from "../supervisor-logic.js";

const STOPPED_REPLY = { ok: false, stopped: true, error: "freefall_stopped" } as const;
/** How long Stop's confirmation follows a stopped command; past it, the command stays pending. */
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
  /** Refused at some point: Stop met it before or while it ran. */
  refused(): boolean;
  /** Refused before anything of it reached the computer. */
  unsent(): boolean;
  /** Called when Stop arrives while this request is open. */
  onStop(interrupt: () => void): void;
  /**
   * Keeps the request counted while its command runs, even after the reply has gone. The
   * release takes the exec to follow, or whether the work is known to have ended; a command
   * not seen to exit stays counted, so Stop stays unconfirmed.
   */
  hold(): (ended: Docker.Exec | boolean | undefined) => void;
  end(): void;
};

type StopRecord = { started: boolean; boot: string };

const keyOf = (computerId: string, runId: string) => `${computerId}\n${runId}`;

/** True only once Docker reports the process has exited. */
async function exited(exec: Docker.Exec) {
  try {
    return await pollUntil(async () => !(await exec.inspect()).Running, {
      intervalMs: 100,
      timeoutMs: EXIT_WAIT_MS,
      onTimeout: () => false,
    });
  } catch {
    return false;
  }
}

/** One line per Stop: computer, run, whether a command had started, the recording process. */
function parseLine(line: string): [string, StopRecord] {
  const fields: unknown = JSON.parse(line);
  if (
    !Array.isArray(fields) ||
    fields.length !== 4 ||
    !fields.every((field, index) =>
      index === 2 ? typeof field === "boolean" : typeof field === "string" && field.length > 0,
    )
  )
    throw new Error("malformed Pilot Stop line");
  const [computerId, runId, started, boot] = fields as [string, string, boolean, string];
  return [keyOf(computerId, runId), { started, boot }];
}

/**
 * Pilot Stop on the bot computers, kept where the bot cannot write: the supervisor's memory
 * and a file in its data folder, outside every bot's home. A Stop is blocked in memory and
 * its commands interrupted first, then synced to disk before Stop answers, so a restart
 * refuses the run too. If the file cannot be read or written, every run is refused and Stop
 * stays unconfirmed. The file only grows: it is read whole at start.
 *
 * `boot` names this supervisor process. The commands it started do not show in the next
 * process, so only the process that recorded a Stop can confirm it.
 */
export function createPilotStops(file: string, boot: string = randomUUID()) {
  const stopped = new Map<string, StopRecord>();
  let failed = false;
  try {
    const text = readFileSync(file, "utf8");
    // Every Stop ends its line; a cut line means a write that never finished.
    if (text && !text.endsWith("\n")) throw new Error("cut Pilot Stop line");
    for (const line of text.split("\n").slice(0, -1)) stopped.set(...parseLine(line));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") failed = true;
  }
  const isStopped = (key: string) => failed || stopped.has(key);
  const active = new Map<string, Set<Work>>();
  const settled = new Map<string, Set<() => void>>();

  const pending = (key: string) =>
    [...(active.get(key) ?? [])].filter((work) => work.dispatched && (!work.ended || work.running))
      .length;
  const changed = (key: string) => {
    for (const check of settled.get(key) ?? []) check();
  };
  const remember = (computerId: string, runId: string, record: StopRecord) => {
    const folder = path.dirname(file);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const created = !existsSync(file);
    const fd = openSync(file, "a", 0o600);
    try {
      appendFileSync(fd, `${JSON.stringify([computerId, runId, record.started, record.boot])}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (!created) return;
    // A new file is durable only once its folder entry is.
    const dir = openSync(folder, "r");
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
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
      refused: () => work.refused,
      unsent: () => work.refused && !work.dispatched,
      onStop(interrupt) {
        work.interrupt = interrupt;
      },
      hold() {
        work.running++;
        track();
        return (ended) => {
          void (typeof ended === "object" ? exited(ended) : Promise.resolve(ended !== false)).then(
            (done) => {
              if (!done) return;
              work.running--;
              release();
            },
          );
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
   * command had already reached the computer; `pending` counts those not yet seen to exit,
   * and also counts as pending what this process cannot vouch for: a Stop recorded by an
   * earlier process, and commands it did not start (`foreign`).
   */
  async function stop(
    computerId: string,
    runId: string,
    settleMs = 0,
    foreign: () => Promise<number> = async () => 0,
  ) {
    const key = keyOf(computerId, runId);
    let record = stopped.get(key);
    if (!record) {
      const works = [...(active.get(key) ?? [])];
      record = { started: works.some((work) => work.dispatched), boot };
      stopped.set(key, record);
      for (const work of works) work.interrupt?.();
      try {
        remember(computerId, runId, record);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
    if (failed) throw new Error("Pilot Stops unavailable");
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
    const unknown = await foreign().catch(() => 1);
    return {
      ok: true as const,
      stopped: true as const,
      started: record.started,
      pending: pending(key) + unknown + (record.boot === boot ? 0 : 1),
      boot,
    };
  }

  return { admit, stop };
}

/** Commands this process started that may still run, so Stop can tell them from earlier ones. */
const ownExecs = new Set<string>();

/** Running commands in the container that this process did not start, as Docker reports. */
export async function foreignExecs(container: Docker.Container) {
  const { ExecIDs } = await container.inspect();
  const unknown = (ExecIDs ?? []).filter((id) => !ownExecs.has(id));
  const running = await Promise.all(
    unknown.map((id) =>
      docker
        .getExec(id)
        .inspect()
        .then(
          (info) => info.Running,
          () => true,
        ),
    ),
  );
  return running.filter(Boolean).length;
}

const pilotStops = createPilotStops(path.join(dataDir, "secondfire-pilot-stops.log"));
export const admitPilotWork = pilotStops.admit;
export const stopPilotRun = pilotStops.stop;

/** The gated request this code runs for, if any: every command it starts goes through Stop. */
const gated = new AsyncLocalStorage<PilotWork>();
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
 * preparing the computer) or between two of its actions also ends in 409. Stop's own
 * teardown passes, and Freefall gates each gesture itself.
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
  try {
    await gated.run(work, next);
  } finally {
    work.end();
  }
  if (work.refused()) c.res = pilotStopped(c);
};

/**
 * A request's actions one at a time, so each is checked right before it leaves and Stop
 * between two of them stops the rest. Without a gated run they go together. Once one
 * action has run, a lost control service is a failure, never a reason to replay them all.
 */
async function eachPilotAction<A, R extends { completed: number }>(
  actions: A[],
  send: (batch: A[], last: boolean) => Promise<R>,
): Promise<R> {
  if (!gated.getStore()) return send(actions, true);
  let completed = 0;
  let result: R | undefined;
  for (let index = 0; index < Math.max(actions.length, 1); index++) {
    try {
      result = await send(actions.slice(index, index + 1), index >= actions.length - 1);
    } catch (error) {
      if (index && isComputerControlUnavailable(error))
        throw new Error("computer control lost after an action", { cause: error });
      throw error;
    }
    completed += result.completed;
  }
  return { ...(result as R), completed };
}

/**
 * One call to the computer's control service: it leaves only if the run is still open, and
 * stays pending until its reply, the proof that the service finished it.
 */
async function pilotControl<T>(send: () => Promise<T>): Promise<T> {
  const work = gated.getStore();
  if (!work) return send();
  if (!work.dispatch()) throw new PilotStoppedError();
  const release = work.hold();
  try {
    const value = await send();
    release(true);
    return value;
  } catch (error) {
    release(isComputerControlUnavailable(error));
    throw error;
  }
}

/** Actions through the computer's control service: one action per call, each gated. */
export const controlEachAction = <A, R extends { completed: number }>(
  actions: A[],
  send: (batch: A[], last: boolean) => Promise<R>,
) => eachPilotAction(actions, (batch, last) => pilotControl(() => send(batch, last)));

/** Actions through Docker, one command per action, each gated by `pilotCommand`. */
export const replayEachAction = <A>(actions: A[], send: (batch: A[]) => Promise<void>) =>
  eachPilotAction(actions, async (batch) => {
    await send(batch);
    return { completed: batch.length };
  });

/**
 * Every container command: it starts only if its run is still open right before Docker
 * starts it, and stays pending until Docker reports its process has exited. This process
 * remembers the commands it started until then, so Stop can tell them from earlier ones.
 */
export function pilotCommand<T, O extends { onExec?: (exec: Docker.Exec) => void }>(
  options: O,
  run: (options: O) => Promise<T>,
): Promise<T> {
  const work = gated.getStore();
  if (work && !work.open()) return Promise.reject(new PilotStoppedError());
  const release = work?.hold();
  let started: Docker.Exec | undefined;
  return run({
    ...options,
    onExec(exec: Docker.Exec) {
      if (work && !work.dispatch()) throw new PilotStoppedError();
      started = exec;
      ownExecs.add(exec.id);
      options.onExec?.(exec);
    },
  }).finally(() => {
    release?.(started);
    const exec = started;
    if (exec) void exited(exec).then((done) => done && ownExecs.delete(exec.id));
  });
}
