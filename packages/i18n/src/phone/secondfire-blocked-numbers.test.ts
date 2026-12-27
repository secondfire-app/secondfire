import { expect, it } from "vitest";
import { visibleBlocks } from "./secondfire-blocked-numbers.js";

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
