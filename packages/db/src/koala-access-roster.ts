import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { RosterScope } from "./bots/roster-changes.js";
import { followRosterChanges } from "./bots/roster-changes.js";
import { ChangeLatch } from "./threads/event-stream.js";

/** Keep normal chat updates throttled, but never delay permission changes behind that throttle. */
export async function* followKoalaAccessRosterChanges(
  realtime: RealtimeFanout,
  userId: string,
  loadScope: () => Promise<RosterScope>,
  signal?: AbortSignal,
): AsyncGenerator<void> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) return;
  signal?.addEventListener("abort", abort, { once: true });
  const latch = new ChangeLatch();
  const subscriptions = new Map<string, () => Promise<void>>();
  let failure: unknown;
  let pump: Promise<void> | undefined;
  const watch = async () => {
    const scope = await loadScope();
    const topics = new Set(scope.spaceIds.map((spaceId) => `koala-access:${spaceId}`));
    for (const [topic, unsubscribe] of subscriptions) {
      if (topics.has(topic)) continue;
      subscriptions.delete(topic);
      await unsubscribe();
    }
    for (const topic of topics) {
      if (!subscriptions.has(topic))
        subscriptions.set(topic, await realtime.subscribe(topic, () => latch.notify()));
    }
  };
  try {
    await watch();
    pump = (async () => {
      try {
        for await (const _ of followRosterChanges(realtime, userId, loadScope, controller.signal))
          latch.notify();
      } catch (error) {
        failure = error;
        latch.notify();
      }
    })();
    let seen = 0;
    while (!controller.signal.aborted) {
      await latch.waitForChange(seen, 60_000, controller.signal);
      if (controller.signal.aborted) return;
      if (failure) throw failure;
      const changed = seen !== latch.generation;
      seen = latch.generation;
      await watch();
      if (changed) yield;
    }
  } finally {
    controller.abort();
    signal?.removeEventListener("abort", abort);
    await pump;
    await Promise.all([...subscriptions.values()].map((unsubscribe) => unsubscribe()));
  }
}
