import { randomUUID } from "node:crypto";
import { parseScreenLeaseId } from "@rakazo/core/node/screen-lease";
import type { Context, MiddlewareHandler } from "hono";

/**
 * Pilot Stop on the bot computer, held in the supervisor's memory where the bot cannot
 * write. A restart forgets every Stop, so each reply names this process.
 */
export const SUPERVISOR_BOOT = randomUUID();

/** Stopped runs kept per process. The server also refuses every step of a cancelled run. */
const REMEMBERED = 4096;

type Work = { dispatched: boolean; interrupt?: () => void };
export type PilotWork = {
  /** Right before a command reaches the computer. False once the run is stopped. */
  dispatch(): boolean;
  /** Called when Stop arrives while this request is open. */
  onStop(interrupt: () => void): void;
  end(): void;
};

const stopped = new Map<string, { started: boolean }>();
const active = new Map<string, Set<Work>>();
const settled = new Map<string, Set<() => void>>();
const unleased: PilotWork = { dispatch: () => true, onStop() {}, end() {} };

const keyOf = (computerId: string, runId: string) => `${computerId}\n${runId}`;

function pending(key: string) {
  let count = 0;
  for (const work of active.get(key) ?? []) if (work.dispatched) count++;
  return count;
}

/** Undefined when the lease's run is stopped on this computer. */
export function admitPilotWork(
  computerId: string,
  lease: string | undefined,
): PilotWork | undefined {
  if (!lease) return unleased;
  const key = keyOf(computerId, parseScreenLeaseId(lease).ownerId);
  if (stopped.has(key)) return;
  const work: Work = { dispatched: false };
  const works = active.get(key) ?? new Set();
  active.set(key, works);
  works.add(work);
  let ended = false;
  return {
    dispatch() {
      if (stopped.has(key)) return false;
      work.dispatched = true;
      return true;
    },
    onStop(interrupt) {
      work.interrupt = interrupt;
    },
    end() {
      if (ended) return;
      ended = true;
      works.delete(work);
      if (!works.size && active.get(key) === works) active.delete(key);
      for (const check of settled.get(key) ?? []) check();
    },
  };
}

/**
 * Refuses every later command of the run and interrupts the open ones. `started` says a
 * command had already reached the computer; `pending` counts those still running.
 */
export async function stopPilotRun(computerId: string, runId: string, settleMs = 0) {
  const key = keyOf(computerId, runId);
  let record = stopped.get(key);
  if (!record) {
    const works = [...(active.get(key) ?? [])];
    record = { started: works.some((work) => work.dispatched) };
    stopped.set(key, record);
    if (stopped.size > REMEMBERED) stopped.delete(stopped.keys().next().value as string);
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

const works = new WeakMap<Request, PilotWork>();
const held = new WeakSet<Request>();

const READ_ONLY_PAGE_COMMANDS = new Set(["snapshot", "purchase_check"]);

async function readsOnly(c: Context) {
  if (c.req.method === "GET" || c.req.path.endsWith("/observe")) return true;
  if (!c.req.path.endsWith("/browser")) return false;
  const body: unknown = await c.req.json().catch(() => undefined);
  const command = (body as { command?: unknown } | undefined)?.command;
  return typeof command === "string" && READ_ONLY_PAGE_COMMANDS.has(command);
}

/**
 * Refuses a stopped run's requests before they reach the computer. Stop's own teardown
 * passes, and Freefall gates each gesture itself.
 */
export const pilotStopGate: MiddlewareHandler = async (c, next) => {
  const lease = c.req.header("x-rakazo-screen-lease-id");
  if (
    !lease ||
    c.req.header("x-rakazo-cancel-run-work") === "1" ||
    c.req.path.endsWith("/freefall")
  )
    return next();
  const work = admitPilotWork(c.req.param("id") ?? "", lease);
  if (!work) return c.json({ ok: false, stopped: true, error: "freefall_stopped" }, 409);
  // Without a gate inside the command, an admitted write counts as sent.
  if (!(await readsOnly(c))) work.dispatch();
  works.set(c.req.raw, work);
  try {
    await next();
  } finally {
    if (!held.has(c.req.raw)) work.end();
  }
};

/** For a streamed command: keeps the request open until the command itself ends. */
export function holdPilotWork(request: Request): () => void {
  const work = works.get(request);
  if (!work) return () => {};
  held.add(request);
  return () => work.end();
}
