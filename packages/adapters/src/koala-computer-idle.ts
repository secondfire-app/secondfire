import type { JobPublisher } from "@rakazo/adapter-kit";
import { runAsSystem } from "@rakazo/db";

/**
 * Koala fork, revisione del Coordinatore (21/11/2026): a computer was stopped for idleness 5
 * minutes after it started, in the middle of a turn, and the agent read «container … is not
 * running». The rules now are:
 *
 * - every use restarts the idle time: shell, browser, files and desktop of an agent's turn (here),
 *   and a person's screen, files and terminal (the computer routes already restart it);
 * - a turn in progress keeps the computer on until it ends, whoever's chat it belongs to;
 * - the computer sleeps only 5 minutes after its last use, once the turn has ended.
 *
 * The idle check runs as the computer's owner, and the chat barrier hid from them the turn of a
 * colleague's private chat on that computer: no turn, no execution lease, so it stopped the
 * computer. Whether something holds the computer is read across every chat on it, as system:
 * run and lease ids, statuses and times only, never a message or other chat content.
 */
export function koalaReadComputerHolds<T>(read: () => Promise<T>): Promise<T> {
  return runAsSystem(
    "see every turn and lease that holds this computer, whatever chat it belongs to: ids, statuses and times only",
    read,
  );
}

/**
 * The idle check claims the computer it already loaded as its owner, only while no execution lease
 * of any chat holds it: the claim's lease filter must see the leases the barrier hides from them.
 */
export function koalaClaimIdleComputer<T>(claim: () => Promise<T>): Promise<T> {
  return runAsSystem(
    "claim the owner's computer for sleep only while no turn of any chat holds it",
    claim,
  );
}

type RestartIdle = (jobs: JobPublisher, computerId: string) => void;

type LazyComputer<C> = {
  get(): Promise<C>;
  readonly ready: C | undefined;
  throwIfFailed(): void;
};

/**
 * A tool reaches the computer several times per call (files to copy, the call itself), so a
 * burst restarts the idle time once. The turn holds the computer anyway while it runs, and its
 * end restarts the idle time exactly.
 */
export const KOALA_IDLE_RESTART_EVERY_MS = 15_000;

/** The run's computer, whose every use by a tool of the turn restarts the idle time. */
export function koalaRestartIdleOnUse<C>(
  lazy: LazyComputer<C>,
  restart: {
    jobs: JobPublisher;
    computerId: string;
    schedule: RestartIdle;
    now?: () => number;
  },
): LazyComputer<C> {
  const now = restart.now ?? Date.now;
  let restartedAt: number | undefined;
  return {
    async get() {
      const computer = await lazy.get();
      const at = now();
      if (restartedAt === undefined || at - restartedAt >= KOALA_IDLE_RESTART_EVERY_MS) {
        restartedAt = at;
        restart.schedule(restart.jobs, restart.computerId);
      }
      return computer;
    },
    get ready() {
      return lazy.ready;
    },
    throwIfFailed() {
      lazy.throwIfFailed();
    },
  };
}

/** When a turn that held the computer ends, the idle time starts again from now. */
export function koalaRestartIdleAfterTurn(
  jobs: JobPublisher,
  computerId: string | undefined,
  schedule: RestartIdle,
): void {
  if (computerId) schedule(jobs, computerId);
}
