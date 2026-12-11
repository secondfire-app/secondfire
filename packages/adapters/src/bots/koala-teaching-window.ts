import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";

export async function teachingWindowTitle(
  sandbox: SandboxProvider,
  computer: ComputerRef,
  context: AdapterContext,
): Promise<string | undefined> {
  try {
    const metadata = await sandbox.act(
      computer,
      { actions: [], observe: false, windowTitle: true },
      context,
    );
    if (metadata.windowTitle !== undefined) return metadata.windowTitle ?? undefined;
  } catch {
    // Older providers can still return their normal observation.
  }
  return (await sandbox.observe(computer, context)).activeWindow?.title;
}
