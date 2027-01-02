import { useMemo, useSyncExternalStore } from "react";

const MINUTE = 60_000;

const currentMinute = () => Math.floor(Date.now() / MINUTE) * MINUTE;

function subscribe(listener: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    timer = setTimeout(
      () => {
        wait();
        listener();
      },
      MINUTE - (Date.now() % MINUTE),
    );
  };
  wait();
  return () => clearTimeout(timer);
}

const paused = () => () => {};

/** Both Home screens tick on the minute and read the current minute on resume. */
export function useMinute(active = true): Date {
  const minute = useSyncExternalStore(active ? subscribe : paused, currentMinute);
  return useMemo(() => new Date(minute), [minute]);
}
