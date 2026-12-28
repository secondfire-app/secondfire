import type { UserDeviceGateway } from "@secondfire/adapters";
import type { WindowWatchProposal } from "@secondfire/contracts";
import { WINDOW_WATCH_MAX_FRAME_LENGTH } from "@secondfire/contracts";

type Actor = { userId: string; spaceId: string };
type DeviceRequest = Parameters<UserDeviceGateway["request"]>[1];

/** The request the computer receives; it pins the Space of the first watch. */
export function windowWatchRequest(
  actor: Actor,
  call:
    | { method: "windowWatch" }
    | { method: "windowWatchStop" }
    | { method: "windowWatchPropose"; proposal: WindowWatchProposal },
): DeviceRequest {
  return { botId: "window-watch", spaceId: actor.spaceId, ...call };
}

/** Only JPEG frames within the live-call limit reach the phone; anything else ends the relay. */
export async function* windowFrames(source: AsyncIterable<unknown>) {
  for await (const frame of source) {
    if (
      typeof frame !== "string" ||
      frame.length > WINDOW_WATCH_MAX_FRAME_LENGTH ||
      !frame.startsWith("/9j/")
    )
      return;
    yield frame;
  }
}
