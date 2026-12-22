import { AsyncLocalStorage } from "node:async_hooks";
import { withAbort } from "@rakazo/core";
import type Docker from "dockerode";

/** How long one check of a computer's start waits for Docker. */
export const CHECK_ANSWER_MS = 8_000;
/** How long a stopped computer's next start waits for its Pilot work to end. */
const REQUESTS_END_MS = 60_000;

/** Pilot work let through on a computer's current start, by container. */
const admitted = new Map<string, { count: number; ended: Array<() => void> }>();
/** The Pilot request some work belongs to, through every callback it starts. */
export const pilotRequest = new AsyncLocalStorage<{ id: string; boot: string }>();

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

/** Counts one piece of Pilot work on a computer until the returned release is called. */
export function admit(id: string) {
  const entry = admitted.get(id) ?? { count: 0, ended: [] };
  admitted.set(id, entry);
  entry.count += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.count -= 1;
    if (entry.count) return;
    admitted.delete(id);
    for (const resolve of entry.ended) resolve();
  };
}

/**
 * Work a Pilot request goes on with after its response left, such as a command whose output
 * still streams: the computer does not start again until it ends.
 */
export function holdPilotRequest() {
  const current = pilotRequest.getStore();
  return current ? admit(current.id) : () => {};
}

/** Right before a command starts in the computer: Pilot work runs only on its own start. */
export async function assertPilotBoot(container: Docker.Container) {
  const current = pilotRequest.getStore();
  if (!current) return;
  if (!runs(await inspect(container, AbortSignal.timeout(CHECK_ANSWER_MS)), current.boot))
    throw new Error("This computer was turned off by Stop.");
}

/**
 * Before a stopped computer starts again: Pilot work let through on its earlier start ends
 * first, so work between two of its own steps never goes on with the new start.
 */
export function pilotRequestsEnded(id: string) {
  const entry = admitted.get(id);
  if (!entry) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Pilot requests still running on this computer")),
      REQUESTS_END_MS,
    );
    entry.ended.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}
