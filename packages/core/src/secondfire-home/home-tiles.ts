/** Requests stay first. The timeline always takes the full width below the other tiles. */
const movableTiles = [
  "working",
  "finished",
  "automations",
  "computers",
  "callBack",
  "companyNumber",
] as const;
export type MovableTile = (typeof movableTiles)[number];
export type HomeTile = MovableTile | "day";
/** The same storage may be used by a window running a newer version. */
export type TileSettings = {
  order?: string[];
  show?: Partial<Record<string, boolean>>;
};

const movable = (id: string): id is MovableTile => movableTiles.some((tile) => tile === id);

export function orderedTiles({ order = [] }: TileSettings) {
  return [...new Set([...order.filter(movable), ...movableTiles])];
}

/** Use the chart layout only when there are recorded completions and no saved order. */
export function resultTileSettings(settings: TileSettings, chart: boolean): TileSettings {
  return chart && !settings.order?.length
    ? {
        ...settings,
        order: ["working", "finished", "callBack", "companyNumber", "computers", "automations"],
      }
    : settings;
}

export function readTileSettings(raw: string | null): TileSettings {
  if (!raw) return {};
  try {
    const data = JSON.parse(raw);
    const order: string[] = Array.isArray(data?.order)
      ? data.order.filter(
          (id: unknown) => typeof id === "string" && id && id !== "day" && id !== "requests",
        )
      : [];
    const show = Object.fromEntries(
      Object.entries(data?.show ?? {}).filter(
        (pair): pair is [string, boolean] =>
          !!pair[0] && pair[0] !== "requests" && typeof pair[1] === "boolean",
      ),
    );
    return { order: [...new Set(order)], show };
  } catch {
    return {};
  }
}

/** Reorder only the tiles we know. Unrecognized names keep their original slots. */
function replaceKnown({ order = [] }: TileSettings, next: readonly MovableTile[]) {
  let index = 0;
  return [...new Set([...order, ...movableTiles])].map((id) => (movable(id) ? next[index++]! : id));
}

export function moveTile(settings: TileSettings, tile: MovableTile, target: MovableTile) {
  const order = orderedTiles(settings);
  const position = order.indexOf(target);
  order.splice(order.indexOf(tile), 1);
  order.splice(position, 0, tile);
  return { ...settings, order: replaceKnown(settings, order) };
}

export function showAllTiles(settings: TileSettings) {
  const show = Object.fromEntries(
    Object.entries(settings.show ?? {}).filter(([id]) => id !== "day" && !movable(id)),
  );
  return { ...settings, show };
}

export function resetTiles(settings: TileSettings) {
  const order = settings.order?.some((id) => !movable(id))
    ? replaceKnown(settings, movableTiles)
    : undefined;
  return { ...showAllTiles(settings), order };
}
