import type { WindowWatchEvent, WindowWatchProposal } from "@secondfire/contracts";
import { WindowWatchEventSchema } from "@secondfire/contracts";
import { captureApiRequestContext, rpc } from "../api/api";
import { subscribeRpcEvents } from "../api/api-live";

/** Frames of the window shared on one of the person's own computers, until either side stops. */
export async function watchWindow(
  deviceId: string,
  onFrame: (jpeg: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const context = await captureApiRequestContext();
  await subscribeRpcEvents<WindowWatchEvent>(
    "windowWatch/frames",
    { deviceId },
    (event) => {
      if (event.type === "frame" && !signal.aborted) onFrame(event.jpeg);
    },
    signal,
    context,
    undefined,
    (json) => WindowWatchEventSchema.safeParse(json).data ?? null,
  );
}

/** Sends one proposal. The person at the computer must confirm it before anything happens. */
export async function proposeOnWindow(deviceId: string, proposal: WindowWatchProposal) {
  const { outcome } = await rpc("windowWatch/propose", { deviceId, proposal }, { timeoutMs: null });
  return outcome;
}

export async function stopWindowWatch(deviceId: string) {
  await rpc("windowWatch/stop", { deviceId });
}
