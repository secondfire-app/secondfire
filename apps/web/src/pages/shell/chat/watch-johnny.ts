import { followStream } from "@secondfire/core";
import { createSpaceRpc } from "../../../lib/query/rpc";

export function watchJohnny(spaceId: string, refresh: () => void) {
  const space = createSpaceRpc(spaceId);
  return followStream(
    (signal) => space.notifications.subscribe(undefined, { signal }),
    (frame) => {
      if (frame.type === "johnny") refresh();
    },
    refresh,
  );
}
