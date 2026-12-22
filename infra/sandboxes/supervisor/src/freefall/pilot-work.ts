import { AsyncLocalStorage } from "node:async_hooks";
import { withAbort } from "@rakazo/core";
import type Docker from "dockerode";

/** How long one Docker call of Pilot work waits for an answer. */
export const CHECK_ANSWER_MS = 8_000;
/** How long a stopped computer's next start waits for Docker calls still in flight. */
const WORK_END_MS = 60_000;
const STOPPED = "This computer was turned off by Stop.";

/**
 * Docker calls that may still change a computer, by container: a command being launched for a
 * Pilot request, or a Stop. Each counts until Docker answers it, even after its caller gave up.
 */
const inFlight = new Map<string, Set<Promise<void>>>();
/** The start a computer's Pilot requests run on, and the signal that ends them. */
const requests = new Map<string, { boot: string; ended: AbortController }>();
/** The Pilot request some work belongs to, through every callback it starts. */
export const pilotRequest = new AsyncLocalStorage<{
  id: string;
  boot: string;
  signal: AbortSignal;
}>();

export async function inspect(container: Docker.Container, signal: AbortSignal) {
  try {
    return await withAbort(container.inspect(), signal);
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 404) return undefined;
    throw error;
  }
}

export const runs = (info: Docker.ContainerInspectInfo | undefined, boot: string) =>
  Boolean(info?.State.Running && info.State.StartedAt === boot);

/** Counts a Docker call on a computer until Docker answers it. */
export function track<T>(id: string, call: Promise<T>) {
  const calls = inFlight.get(id) ?? new Set();
  inFlight.set(id, calls);
  const done = call.then(
    () => undefined,
    () => undefined,
  );
  calls.add(done);
  void done.then(() => {
    calls.delete(done);
    if (!calls.size) inFlight.delete(id);
  });
  return call;
}

/**
 * The signal of a Pilot request on a computer's running start. A request on a later start
 * proves the earlier one ended, so that start's requests end.
 */
export function pilotRequestSignal(id: string, boot: string): AbortSignal {
  const current = requests.get(id);
  if (current?.boot === boot) return current.ended.signal;
  current?.ended.abort();
  const next = { boot, ended: new AbortController() };
  requests.set(id, next);
  return next.ended.signal;
}

/** Once Docker proved a start ended: its requests end, and their streams close. */
export function endPilotRequests(id: string, boot: string) {
  const current = requests.get(id);
  if (current?.boot !== boot) return;
  requests.delete(id);
  current.ended.abort();
}

/** Calls `end` once the current Pilot request's start ended. Returns the unsubscribe. */
export function onPilotEnd(end: () => void) {
  const signal = pilotRequest.getStore()?.signal;
  if (!signal) return () => {};
  if (signal.aborted) {
    end();
    return () => {};
  }
  signal.addEventListener("abort", end, { once: true });
  return () => signal.removeEventListener("abort", end);
}

/**
 * A Pilot command's output stream: once its start ended it closes, and the work that waits
 * for its reader stops waiting, even when nothing ever reads it.
 */
export function closeOnPilotEnd(
  output: ReadableStreamDefaultController<Uint8Array>,
  ...stopWaiting: Array<() => void>
) {
  return onPilotEnd(() => {
    for (const stop of stopWaiting) stop();
    output.error(new Error(STOPPED));
  });
}

type Launcher = { exec(options: Docker.ExecCreateOptions): Promise<Docker.Exec> };
type Output = NodeJS.ReadWriteStream & { destroy(): void };

/**
 * The container a command is launched in. For a Pilot request, the start is checked right
 * before Docker launches the command, and the launch counts until Docker answered it: a
 * stopped computer never starts again while a command of its earlier start may still begin.
 * Once launched, the command ends with its start and its output with the request, so a
 * reader that never reads holds nothing. Every Docker call here has a time limit.
 */
export function pilotContainer(container: Docker.Container): Launcher {
  const current = pilotRequest.getStore();
  if (!current) return container;
  const answer = <T>(call: Promise<T>) => withAbort(call, AbortSignal.timeout(CHECK_ANSWER_MS));
  return {
    exec: async (options) => {
      const exec = await answer(container.exec(options));
      const start = exec.start.bind(exec);
      const read = exec.inspect.bind(exec);
      exec.start = (async (startOptions: Docker.ExecStartOptions) => {
        const launched = track(
          current.id,
          (async () => {
            const info = await inspect(container, AbortSignal.timeout(CHECK_ANSWER_MS));
            if (!runs(info, current.boot)) throw new Error(STOPPED);
            return (await start(startOptions)) as Output;
          })(),
        );
        const output = await answer(launched).catch((error: unknown) => {
          // Launched after this request gave up: nothing reads its output.
          void launched.then(
            (late) => late.destroy(),
            () => undefined,
          );
          throw error;
        });
        output.once(
          "close",
          onPilotEnd(() => output.destroy()),
        );
        return output;
      }) as Docker.Exec["start"];
      exec.inspect = (() => answer(read())) as Docker.Exec["inspect"];
      return exec;
    },
  };
}

/**
 * Before a stopped computer starts again: Docker calls still in flight on it end first, so a
 * late command or Stop never reaches the new start. Without that in time it does not start.
 */
export async function pilotWorkEnded(id: string) {
  const calls = inFlight.get(id);
  if (!calls) return;
  await withAbort(Promise.all(calls), AbortSignal.timeout(WORK_END_MS)).catch(() => {
    throw new Error("A Docker call on this computer is still running; try again shortly.");
  });
}
