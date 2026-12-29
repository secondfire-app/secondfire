/** Requests stay first. The timeline always takes the full width below the other tiles. */
export const movableTiles = ["working", "finished", "computers", "automations"] as const;
export type MovableTile = (typeof movableTiles)[number];
export type HomeTile = MovableTile | "day";
export type TileSettings = {
  order?: MovableTile[];
  show?: Partial<Record<HomeTile, boolean>>;
};

export function orderedTiles({ order = [] }: TileSettings) {
  return [...new Set([...order, ...movableTiles])];
}

export function readTileSettings(raw: string | null): TileSettings {
  if (!raw) return {};
  try {
    const data = JSON.parse(raw);
    const order = Array.isArray(data?.order)
      ? data.order.filter((id: unknown) => movableTiles.some((tile) => tile === id))
      : [];
    const show: TileSettings["show"] = {};
    for (const id of [...movableTiles, "day"] as const) {
      const shown = data?.show?.[id];
      if (typeof shown === "boolean") show[id] = shown;
    }
    return { order: orderedTiles({ order }), show };
  } catch {
    return {};
  }
}

/** Hidden tiles keep their position even when today's data cannot fill them. */
export function moveTile(settings: TileSettings, tile: MovableTile, target: MovableTile) {
  const order = orderedTiles(settings);
  const position = order.indexOf(target);
  order.splice(order.indexOf(tile), 1);
  order.splice(position, 0, tile);
  return { ...settings, order };
}
