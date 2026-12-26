import type { SpeechRecognizer } from "../voice/dictation";

// Can be turned off in a JavaScript-only update without changing the native runtime.
export const turnCapturePolicy = { enabled: true };
const HANDOFF_MS = 1_500;

// A timeout cancels the waiter. Only a native acknowledgement releases the microphone.
function microphone() {
  const owners = new Set<Promise<void>>();
  return {
    hold() {
      let release!: () => void;
      const owner = new Promise<void>((resolve) => {
        release = resolve;
      });
      owners.add(owner);
      return () => {
        owners.delete(owner);
        release();
      };
    },
    get busy() {
      return owners.size !== 0;
    },
    released() {
      return bounded(Promise.all(owners).then(() => !owners.size));
    },
  };
}

export const detectorMic = microphone();
export const ordinaryMic = microphone();

type StopCheck = { probe: () => Promise<boolean>; pending?: Promise<boolean> };
let lastStop: StopCheck | undefined;

async function bounded(result: Promise<boolean>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      result,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), HANDOFF_MS);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Expo can finish before abort, including between automatic recognition restarts.
// Request state first, but never postpone abort into the next dictation session.
export function stopCallDictation(recognizer: SpeechRecognizer) {
  if (!turnCapturePolicy.enabled || !recognizer.getStateAsync) {
    recognizer.abort();
    return;
  }
  const state = recognizer.getStateAsync.bind(recognizer);
  const check: StopCheck = {
    probe: async () => {
      try {
        return await bounded(state().then((value) => value === "inactive"));
      } catch {
        return false;
      }
    },
  };
  lastStop = check;
  const release = ordinaryMic.hold();
  const before = check.probe();
  let listener: { remove(): void } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  check.pending = new Promise<boolean>((resolve) => {
    const finish = (confirmed: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      listener?.remove();
      release();
      resolve(confirmed || check.probe());
    };
    timer = setTimeout(() => finish(false), HANDOFF_MS);
    void before.then((idle) => {
      if (idle) finish(true);
    });
    try {
      listener = recognizer.addListener("end", () => finish(true));
    } catch {
      finish(false);
    }
    try {
      recognizer.abort();
    } catch {
      finish(false);
    }
  });
  void check.pending.then((idle) => {
    if (idle && lastStop === check) lastStop = undefined;
    check.pending = undefined;
  });
}

// An uncertain stop skips this playback. A later one queries the device again.
export async function dictationReleased() {
  const check = lastStop;
  if (!check) return true;
  const idle = await bounded(check.pending ?? check.probe());
  if (lastStop && lastStop !== check) return false;
  if (idle) lastStop = undefined;
  return idle;
}
