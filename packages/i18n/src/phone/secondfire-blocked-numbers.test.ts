import { expect, it } from "vitest";
import { blockRows, changesFor, visibleBlocks } from "./secondfire-blocked-numbers.js";

it("drops a stale filter below six blocks and matches formatted numbers or names", () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    number: `+1415555010${i}`,
    name: i === 0 ? "Test" : null,
    origin: "manual" as const,
    date: "",
    display: "",
    version: String(i),
  }));
  expect(visibleBlocks(rows, "415 555-0101")).toEqual({ searchable: true, items: [rows[1]] });
  expect(visibleBlocks(rows, "TEST").items).toEqual([rows[0]]);
  expect(visibleBlocks(rows.slice(1), "TEST")).toEqual({ searchable: false, items: rows.slice(1) });
});

it("puts numbers still being checked first, each with a way to block and to allow it", () => {
  const version = "1";
  const row = { number: "+14155550100", name: null, date: "", display: "", version };
  const rows = blockRows({ rows: [{ ...row, origin: "caller" }], checks: [row] });
  expect(rows.map(({ origin }) => origin)).toEqual(["check", "caller"]);
  expect(rows.map((shown) => changesFor(shown).map(({ action }) => action))).toEqual([
    ["release", "confirm"],
    ["remove"],
  ]);
  // A server of an earlier release sends no such numbers.
  expect(blockRows({ rows: [] })).toEqual([]);
});
