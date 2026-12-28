import { followStream } from "@secondfire/core";
import { createSpaceRpc } from "../lib/query/rpc";

function watchSpace(kind: "memory" | "koalaWorkspace", spaceId: string, refresh: () => void) {
  // SECONDFIRE: memory
  const space = createSpaceRpc(spaceId);
  return followStream(
    (signal) => space.notifications.subscribe(undefined, { signal }),
    (frame) => {
      if (frame.type === kind) refresh();
    },
    refresh,
  );
}

export const watchWorkspace = (spaceId: string, refresh: () => void) =>
  watchSpace("koalaWorkspace", spaceId, refresh); // SECONDFIRE: memory

export const watchMemory = (spaceId: string, refresh: () => void) =>
  watchSpace("memory", spaceId, refresh); // SECONDFIRE: memory
