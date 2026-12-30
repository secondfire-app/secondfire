import type { SpaceQueries } from "../../lib/query/query";

let current: { queries: SpaceQueries; stop: () => void } | undefined;

/** A window shows at most one screen, even during a change from the tile to the complete list. */
export function watchOneScreen(queries: SpaceQueries, stop: () => void) {
  current?.stop();
  current = { queries, stop };
  return () => {
    if (current?.stop === stop) current = undefined;
  };
}

export function closeChangedScreen(queries: SpaceQueries, signal: string) {
  if (
    current?.queries === queries &&
    (signal === "computerUpdates" ||
      signal === "capabilities" ||
      signal === "roster" ||
      signal === "organizations")
  )
    current.stop();
}
