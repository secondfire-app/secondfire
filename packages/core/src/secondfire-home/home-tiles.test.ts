import { expect, it } from "vitest";
import {
  moveTile,
  orderedTiles,
  readTileSettings,
  resetTiles,
  resultTileSettings,
} from "./home-tiles.js";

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
    "companyNumber",
  ]);
  expect(next.show?.finished).toBe(false);
  expect(orderedTiles(moveTile(next, "automations", "computers"))).toEqual([
    "finished",
    "working",
    "computers",
    "automations",
    "callBack",
    "companyNumber",
  ]);
  expect(orderedTiles(saved)[1]).toBe("working");
  expect(readTileSettings("{invalid")).toEqual({});
});

it("orders automations before computers until the person moves one", () => {
  expect(orderedTiles({})).toEqual([
    "working",
    "finished",
    "automations",
    "computers",
    "callBack",
    "companyNumber",
  ]);
});

it("retains choices and positions from a newer window without drawing unsupported tiles", () => {
  const saved = readTileSettings(
    JSON.stringify({
      order: ["working", "finished", "sales", "automations", "payroll", "computers"],
      show: { working: false, payroll: false, sales: true },
    }),
  );
  expect(orderedTiles(saved)).not.toContain("sales");
  const changed = moveTile(saved, "computers", "working");
  const reopened = readTileSettings(
    JSON.stringify({ ...changed, show: { ...changed.show, working: true } }),
  );
  expect(reopened.show).toEqual({ working: true, payroll: false, sales: true });
  expect(reopened.order?.[2]).toBe("sales");
  expect(reopened.order?.[4]).toBe("payroll");
  const reset = resetTiles(reopened);
  expect(reset.show).toEqual({ payroll: false, sales: true });
  expect(reset.order?.[2]).toBe("sales");
  expect(orderedTiles(reset)).toEqual(orderedTiles({}));
  expect(orderedTiles(reopened)).toEqual([
    "computers",
    "working",
    "finished",
    "automations",
    "callBack",
    "companyNumber",
  ]);
});

it("uses the weekly number only as a default and keeps a chosen order", () => {
  const weekly = resultTileSettings({}, true);
  expect(orderedTiles(weekly)).toEqual([
    "working",
    "finished",
    "companyNumber",
    "computers",
    "automations",
    "callBack",
  ]);
  const choice = moveTile(weekly, "automations", "working");
  expect(orderedTiles(resultTileSettings(choice, true))[0]).toBe("automations");
  expect(orderedTiles(resultTileSettings(choice, false))[0]).toBe("automations");
});
