import { expect, it } from "vitest";
import { moveTile, orderedTiles, readTileSettings, resetTiles } from "./home-tiles.js";

it("keeps a hidden tile in place and appends missing choices just once", () => {
  const saved = readTileSettings(
    JSON.stringify({
      order: ["finished", "day", "finished", "unknown", "working"],
      show: { requests: false, finished: false, automations: "false", day: true },
    }),
  );
  expect(saved.show).toEqual({ finished: false, day: true });
  const next = moveTile(saved, "automations", "working");
  expect(orderedTiles(next)).toEqual([
    "finished",
    "automations",
    "working",
    "computers",
    "callBack",
  ]);
  expect(next.show?.finished).toBe(false);
  expect(orderedTiles(moveTile(next, "automations", "computers"))).toEqual([
    "finished",
    "working",
    "computers",
    "automations",
    "callBack",
  ]);
  expect(orderedTiles(saved)[1]).toBe("working");
  expect(readTileSettings("{invalid")).toEqual({});
});

it("orders automations before computers until the person moves one", () => {
  expect(orderedTiles({})).toEqual(["working", "finished", "automations", "computers", "callBack"]);
});

it("retains choices and positions from a newer window without drawing unsupported tiles", () => {
  const saved = readTileSettings(
    JSON.stringify({
      order: ["working", "finished", "companyNumber", "automations", "companyRevenue", "computers"],
      show: { working: false, companyRevenue: false, companyNumber: true },
    }),
  );
  expect(orderedTiles(saved)).not.toContain("companyNumber");
  const changed = moveTile(saved, "computers", "working");
  const reopened = readTileSettings(
    JSON.stringify({ ...changed, show: { ...changed.show, working: true } }),
  );
  expect(reopened.show).toEqual({ working: true, companyRevenue: false, companyNumber: true });
  expect(reopened.order?.[2]).toBe("companyNumber");
  expect(reopened.order?.[4]).toBe("companyRevenue");
  const reset = resetTiles(reopened);
  expect(reset.show).toEqual({ companyRevenue: false, companyNumber: true });
  expect(reset.order?.[2]).toBe("companyNumber");
  expect(orderedTiles(reset)).toEqual(orderedTiles({}));
  expect(orderedTiles(reopened)).toEqual([
    "computers",
    "working",
    "finished",
    "automations",
    "callBack",
  ]);
});
