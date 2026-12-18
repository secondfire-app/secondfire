import type { HostScreenAction } from "@rakazo/adapters/host-screen";
import type { LiveWindowTarget } from "../this-computer/host-screen.js";

/** Same JPEG limit the live call applies to window frames. */
const MAX_FRAME_LENGTH = 700_000;

export type ProposalOutcome = "applied" | "declined" | "superseded" | "stopped";

export type WindowWatchDeps = {
  /** The window the person shared from Point and Ask, while that share lasts. */
  target: (grant: string) => LiveWindowTarget | undefined;
  /** Base64 JPEG frames of that one window. */
  frames: (target: LiveWindowTarget, signal: AbortSignal) => AsyncIterable<string>;
  /** Asks the person at the Mac. Input never runs without a yes here. */
  confirm: (app: string, actions: readonly HostScreenAction[]) => Promise<boolean>;
  act: (
    target: LiveWindowTarget,
    actions: readonly HostScreenAction[],
    signal: AbortSignal,
  ) => Promise<unknown>;
  locked: () => boolean;
};

/**
 * Lets another device watch the one window shared on this Mac. The watcher can only propose
 * input: the person at the Mac confirms each proposal, and Stop ends frames and proposals.
 */
export function createWindowWatch(deps: WindowWatchDeps, share: { grant: string; app: string }) {
  const stopped = new AbortController();
  let latest = 0;

  function current() {
    if (stopped.signal.aborted || deps.locked()) return undefined;
    const target = deps.target(share.grant);
    if (!target || target.signal.aborted) return undefined;
    return target;
  }

  function stop() {
    stopped.abort();
  }

  return {
    stop,
    get stopped() {
      return stopped.signal.aborted;
    },

    /** Forwards frames until Stop, the share ending, or a locked screen. */
    async watch(onFrame: (jpeg: string) => void) {
      const target = current();
      if (!target) return stop();
      const signal = AbortSignal.any([stopped.signal, target.signal]);
      for await (const frame of deps.frames(target, signal)) {
        if (signal.aborted || !current()) break;
        if (frame.length > MAX_FRAME_LENGTH || !frame.startsWith("/9j/")) break;
        onFrame(frame);
      }
      stop();
    },

    /** Only the newest proposal can run; an older one waiting for its answer is dropped. */
    async propose(actions: readonly HostScreenAction[]): Promise<ProposalOutcome> {
      const id = ++latest;
      if (!actions.length || !current()) return "stopped";
      const yes = await deps.confirm(share.app, actions);
      if (id !== latest) return "superseded";
      const target = current();
      if (!target) return "stopped";
      if (!yes) return "declined";
      await deps.act(target, actions, AbortSignal.any([stopped.signal, target.signal]));
      return "applied";
    },
  };
}

export type WindowWatch = ReturnType<typeof createWindowWatch>;
