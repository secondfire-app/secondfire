import type { AccessibilityInfo } from "react-native";

type MotionSource = Pick<typeof AccessibilityInfo, "isReduceMotionEnabled"> & {
  addEventListener(
    event: "reduceMotionChanged",
    onChange: (value: boolean) => void,
  ): { remove(): void };
};

// One native subscription for all mounted portraits. Stay still until the OS replies.
export function createMotionPreference(getSource: () => MotionSource) {
  const listeners = new Set<() => void>();
  let reduced: boolean | undefined;
  let stop: (() => void) | undefined;

  function update(value: boolean) {
    if (reduced === value) return;
    reduced = value;
    for (const listener of listeners) listener();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    if (!stop) {
      const source = getSource();
      let pending = true;
      const subscription = source.addEventListener("reduceMotionChanged", (value) => {
        pending = false;
        update(value);
      });
      // A newer change or unmount supersedes the initial asynchronous read.
      void source.isReduceMotionEnabled().then(
        (value) => {
          if (pending) update(value);
        },
        () => {
          if (pending) update(true);
        },
      );
      stop = () => {
        pending = false;
        subscription.remove();
        reduced = undefined;
      };
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        stop?.();
        stop = undefined;
      }
    };
  }
  return { subscribe, snapshot: () => reduced };
}
