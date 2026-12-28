import type { AdapterContext, ComputerRef, SandboxProvider } from "@secondfire/adapter-kit";
import { requestDeadline, withAbort } from "@secondfire/core";

const SNAPSHOT_TIMEOUT_MS = 3_000;

export async function teachingWindowTitle(
  sandbox: SandboxProvider,
  computer: ComputerRef,
  context: AdapterContext,
): Promise<string | undefined> {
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
      // Docker answers null whenever it read no title (screen not ready, another lease, timeout
      // or no focused window): nothing was captured, so Stop records no snapshot.
      if (metadata.windowTitle !== undefined) return metadata.windowTitle ?? undefined;
    } catch {
      // Older providers can still return their normal observation within the same deadline.
    }
    deadline.signal.throwIfAborted();
    const observation = await withAbort(sandbox.observe(computer, bounded), deadline.signal);
    return observation.activeWindow?.title ?? "screen captured";
  } finally {
    deadline.dispose();
  }
}
