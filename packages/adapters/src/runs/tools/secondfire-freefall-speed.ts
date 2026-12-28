import { freefallAccess } from "@secondfire/db";

// A final explicit wait already gives the screen time to settle. Never shorten
// an explicit settle interval or an intermediate wait before another input.
export function freefallSettleMs(
  run: freefallAccess.Owner,
  actions: readonly { kind: string; ms?: number }[],
  explicit: unknown,
  delay: number,
) {
  const last = actions.at(-1);
  if (explicit != null || last?.kind !== "wait" || !freefallAccess.knownUnderPilot(run))
    return delay;
  return Math.max(0, delay - (last.ms ?? 0));
}

const categories = new Map([
  ["computer_observe", "screen"],
  ["computer_act", "desktop"],
  ["launch_app", "launch"],
  ["open_path", "open"],
  ["browser_snapshot", "snapshot"],
  ["browser_act", "browser"],
  ["browser_navigate", "navigate"],
  ["shell", "shell"],
  ["write_file", "write"],
]);

// Avoid request-scoped logging, which would add user and run identifiers.
export async function timedFreefall<T>(
  run: freefallAccess.Owner,
  phase: "gate" | "execute",
  name: string,
  work: () => Promise<T>,
): Promise<T> {
  const category = categories.get(name);
  if (!category || !freefallAccess.knownUnderPilot(run)) return work();
  const start = performance.now();
  try {
    return await work();
  } finally {
    const durationMs = Math.round(performance.now() - start);
    process.stderr.write(
      `${JSON.stringify({ category: `freefall.${phase}.${category}`, durationMs })}\n`,
    );
  }
}
