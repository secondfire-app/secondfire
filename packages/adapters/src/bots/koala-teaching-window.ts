import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import { requestDeadline, withAbort } from "@rakazo/core";

const SNAPSHOT_TIMEOUT_MS = 3_000;
const SCREEN_CAPTURED = "screen captured";

export async function teachingWindowTitle(
  sandbox: SandboxProvider,
  computer: ComputerRef,
  context: AdapterContext,
): Promise<string> {
  const deadline = requestDeadline(
    SNAPSHOT_TIMEOUT_MS,
    "Teaching snapshot timed out.",
    context.signal,
  );
  const bounded = { ...context, signal: deadline.signal };
  try {
    try {
      deadline.signal.throwIfAborted();
      const metadata = await withAbort(
        sandbox.act(computer, { actions: [], observe: false, windowTitle: true }, bounded),
        deadline.signal,
      );
      // Docker answers null when no window is focused or its screen is not ready yet.
      if (metadata.windowTitle !== undefined) return metadata.windowTitle ?? SCREEN_CAPTURED;
    } catch {
      // Older providers can still return their normal observation within the same deadline.
    }
    deadline.signal.throwIfAborted();
    const observation = await withAbort(sandbox.observe(computer, bounded), deadline.signal);
    return observation.activeWindow?.title ?? SCREEN_CAPTURED;
  } finally {
    deadline.dispose();
  }
}
