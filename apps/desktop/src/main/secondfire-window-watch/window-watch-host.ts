import type { HostScreen, HostScreenAction } from "@secondfire/adapters/host-screen";
import { HostScreenError } from "@secondfire/adapters/host-screen";
import type { WindowWatchHost } from "@secondfire/adapters/user-device-client";
import type { WindowWatchProposal } from "@secondfire/contracts";
import { abortableDelay } from "@secondfire/core";
import type { LiveWindowTarget } from "../this-computer/host-screen.js";
import type { WindowWatch } from "./window-watch.js";
import { createWindowWatch } from "./window-watch.js";

const WATCH_BOT = "window-watch";
const NOT_SHARED_MESSAGE = "Share a window with Point and Ask on your computer first.";
const DECLINED_MESSAGE = "Watching was declined on your computer.";
const OTHER_SPACE_MESSAGE = "This window is being watched from another Space.";
const CHANGED_MESSAGE = "The window changed. Look again, then propose.";
/** Pause before looking at the window again after it changed. */
const REOBSERVE_MS = 250;

export type DesktopWindowWatchDeps = {
  /** The window currently shared with Point and Ask live, if any. */
  share: () => { grant: string; app: string } | undefined;
  target: (grant: string) => LiveWindowTarget | undefined;
  screen: () => HostScreen | undefined;
  /** `signal` dismisses the question when the phone leaves or the watch ends. */
  confirmWatch: (app: string, signal: AbortSignal) => Promise<boolean>;
  confirmProposal: (
    app: string,
    proposal: WindowWatchProposal,
    signal: AbortSignal,
  ) => Promise<boolean>;
  locked: () => boolean;
  lockSignal: (until: AbortSignal) => AbortSignal;
};

type View = { snapshot: string; width: number; height: number };

/** A proposal on the phone uses fractions of the window; the screen driver uses its pixels. */
export function proposalActions(proposal: WindowWatchProposal, view: View): HostScreenAction[] {
  const x = Math.round(proposal.x * (view.width - 1));
  const y = Math.round(proposal.y * (view.height - 1));
  if (proposal.kind === "click") return [{ kind: "click", x, y }];
  return [{ kind: "scroll", direction: proposal.direction, amount: 3, x, y }];
}

/**
 * The Mac side of watching from the phone. One watch at a time, bound to the Space it started
 * in, on the window already shared with Point and Ask live and only after a yes on the Mac.
 */
export function createDesktopWindowWatch(deps: DesktopWindowWatchDeps): WindowWatchHost {
  type Session = { watch: WindowWatch<WindowWatchProposal>; view?: View };
  let session: Session | undefined;

  function screen() {
    const found = deps.screen();
    if (!found?.watch) throw new HostScreenError(NOT_SHARED_MESSAGE);
    return found;
  }

  function live(spaceId: string) {
    if (!session || session.watch.stopped) {
      session = undefined;
      return undefined;
    }
    if (session.watch.spaceId !== spaceId) throw new HostScreenError(OTHER_SPACE_MESSAGE);
    return session;
  }

  function open(spaceId: string, share: { grant: string; app: string }): Session {
    const opened: Session = {
      watch: createWindowWatch<WindowWatchProposal>(
        {
          target: deps.target,
          lockSignal: deps.lockSignal,
          confirm: deps.confirmProposal,
          async *frames(target, signal) {
            const host = screen();
            while (!signal.aborted) {
              const scope = { botId: WATCH_BOT, signal, liveGrant: share.grant };
              const view = await host.observe({ ...scope, live: true }, target.appId);
              if (!view.canWatch || !view.snapshot || !view.image || !host.watch) return;
              opened.view = {
                snapshot: view.snapshot,
                width: view.image.width,
                height: view.image.height,
              };
              yield* host.watch({ ...scope, snapshot: view.snapshot }, target.appId);
              await abortableDelay(REOBSERVE_MS, signal);
            }
          },
          async act(target, proposal, signal) {
            const view = opened.view;
            if (!view) throw new HostScreenError(CHANGED_MESSAGE);
            const scope = {
              botId: WATCH_BOT,
              signal,
              liveGrant: share.grant,
              snapshot: view.snapshot,
            };
            const result = await screen().act(scope, target.appId, proposalActions(proposal, view));
            if (result.error) throw new HostScreenError(CHANGED_MESSAGE);
          },
        },
        { ...share, spaceId },
      ),
    };
    session = opened;
    return opened;
  }

  return {
    async *watch(spaceId, signal) {
      let current = live(spaceId);
      if (!current) {
        const share = deps.share();
        if (!share || deps.locked()) throw new HostScreenError(NOT_SHARED_MESSAGE);
        const allowed = await deps.confirmWatch(share.app, signal).catch(() => false);
        if (signal.aborted) return;
        if (!allowed) throw new HostScreenError(DECLINED_MESSAGE);
        if (deps.share()?.grant !== share.grant || deps.locked())
          throw new HostScreenError(NOT_SHARED_MESSAGE);
        // Another request may have opened a watch while this one waited for the answer.
        current = live(spaceId) ?? open(spaceId, share);
      }
      yield* current.watch.frames(signal);
    },
    async propose(spaceId, proposal, signal) {
      return (await live(spaceId)?.watch.propose(proposal, signal)) ?? "stopped";
    },
    stop(spaceId) {
      if (session?.watch.spaceId !== spaceId) return;
      session.watch.stop();
      session = undefined;
    },
  };
}
