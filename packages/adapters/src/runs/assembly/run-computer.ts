import type { ComputerRef } from "@rakazo/adapter-kit";

/**
 * A run's computer, started the first time a tool needs it.
 *
 * Remote computers bill while they run, so a run that never touches its computer must not
 * create or resume one. A failed start is kept: every later use rethrows it as a setup failure.
 * Koala fork: a failure `keepsRunGoing` accepts (no computer in this installation) is only the
 * calling tool's error, so later uses rethrow it but the run is neither stopped nor failed.
 */
export function lazyRunComputer(
  start: () => Promise<ComputerRef>,
  onFailure?: () => void,
  keepsRunGoing?: (error: unknown) => boolean,
) {
  let started: Promise<ComputerRef> | undefined;
  let ready: ComputerRef | undefined;
  let failed = false;
  let failure: unknown;
  return {
    get(): Promise<ComputerRef> {
      started ??= start().then(
        (computer) => {
          ready = computer;
          return computer;
        },
        (error: unknown) => {
          if (keepsRunGoing?.(error)) throw error;
          failed = true;
          failure = error;
          onFailure?.();
          throw error;
        },
      );
      return started;
    },
    /** The computer if a tool already started it. */
    get ready(): ComputerRef | undefined {
      return ready;
    },
    throwIfFailed(): void {
      if (failed) throw failure;
    },
  };
}
