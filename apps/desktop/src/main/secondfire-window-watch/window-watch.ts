import type { WindowWatchOutcome } from "@secondfire/contracts";
import { WINDOW_WATCH_MAX_FRAME_LENGTH } from "@secondfire/contracts";
import type { LiveWindowTarget } from "../this-computer/host-screen.js";

export type WindowWatchDeps<P> = {
  /** The window the person shared from Point and Ask, while that share lasts. */
  target: (grant: string) => LiveWindowTarget | undefined;
  /** Base64 JPEG frames of that one window. */
  frames: (target: LiveWindowTarget, signal: AbortSignal) => AsyncIterable<string>;
  /** Asks the person at the Mac. Input never runs without a yes here; `signal` dismisses it. */
  confirm: (app: string, proposal: P, signal: AbortSignal) => Promise<boolean>;
  act: (target: LiveWindowTarget, proposal: P, signal: AbortSignal) => Promise<unknown>;
  /** Aborts when the screen locks, or already aborted while it is locked. Released on `until`. */
  lockSignal: (until: AbortSignal) => AbortSignal;
};

/**
 * Lets another device watch the one window shared on this Mac. The watcher can only propose
 * input: the person at the Mac confirms each proposal, and Stop, the end of the share or a
 * locked screen ends frames, questions and any input still running.
 */
export function createWindowWatch<P>(
  deps: WindowWatchDeps<P>,
  share: { grant: string; app: string; spaceId: string },
) {
  const stopped = new AbortController();
  const halted = AbortSignal.any([stopped.signal, deps.lockSignal(stopped.signal)]);
  halted.addEventListener("abort", () => stopped.abort(), { once: true });
  let latest: AbortController | undefined;
  /** Settles when the previous confirmed proposal has finished acting. */
  let acting: Promise<unknown> = Promise.resolve();

  function current() {
    if (halted.aborted) return undefined;
    const target = deps.target(share.grant);
    if (!target || target.signal.aborted) return undefined;
    return target;
  }

  function stop() {
    stopped.abort();
  }

  return {
    stop,
    spaceId: share.spaceId,
    get stopped() {
      return !current();
    },

    /**
     * Frames until Stop, the share ending, a locked screen or the watcher leaving (`signal`).
     * Only a watcher leaving keeps the watch, so the same phone can reconnect.
     */
    async *frames(signal: AbortSignal): AsyncGenerator<string> {
      const target = current();
      if (!target) return stop();
      const linked = AbortSignal.any([signal, halted, target.signal]);
      try {
        for await (const frame of deps.frames(target, linked)) {
          if (linked.aborted) return;
          if (
            !current() ||
            frame.length > WINDOW_WATCH_MAX_FRAME_LENGTH ||
            !frame.startsWith("/9j/")
          )
            break;
          yield frame;
        }
      } catch (error) {
        stop();
        throw error;
      }
      if (!signal.aborted) stop();
    },

    /**
     * Only the newest proposal can run. A newer one dismisses the older question, aborts its
     * input if it is acting, and acts only after it has finished. Cancelling the request
     * dismisses its question and input too.
     */
    async propose(proposal: P, request?: AbortSignal): Promise<WindowWatchOutcome> {
      const target = current();
      if (!target) return "stopped";
      latest?.abort();
      const mine = new AbortController();
      latest = mine;
      const signal = AbortSignal.any([
        mine.signal,
        halted,
        target.signal,
        ...(request ? [request] : []),
      ]);
      const yes = await deps.confirm(share.app, proposal, signal).catch(() => false);
      if (mine.signal.aborted) return "superseded";
      if (!current()) return "stopped";
      if (request?.aborted) return "cancelled";
      if (!yes) return "declined";
      const previous = acting;
      const run = previous.then(() => {
        signal.throwIfAborted();
        return deps.act(target, proposal, signal);
      });
      acting = run.catch(() => undefined);
      try {
        await run;
      } catch (error) {
        if (mine.signal.aborted) return "superseded";
        if (request?.aborted) return "cancelled";
        if (signal.aborted) return "stopped";
        throw error;
      }
      return "applied";
    },
  };
}

export type WindowWatch<P> = ReturnType<typeof createWindowWatch<P>>;
