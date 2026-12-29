import { expect, it } from "vitest";
import { moveTile, orderedTiles, readTileSettings } from "./home-tiles.js";

it("keeps a hidden tile in place and appends missing choices just once", () => {
  const saved = readTileSettings(
    JSON.stringify({
      order: ["finished", "day", "finished", "unknown", "working"],
      show: { requests: false, finished: false, automations: "false", day: true },
    }),
  );
  expect(saved.show).toEqual({ finished: false, day: true });
  const next = moveTile(saved, "automations", "working");
  expect(orderedTiles(next)).toEqual(["finished", "automations", "working", "computers"]);
  expect(next.show?.finished).toBe(false);
  expect(orderedTiles(moveTile(next, "automations", "computers"))).toEqual([
    "finished",
    "working",
    "computers",
    "automations",
  ]);
  expect(orderedTiles(saved)[1]).toBe("working");
  expect(readTileSettings("{invalid")).toEqual({});
});
