import { i18n } from "@lingui/core";
import { beforeAll, describe, expect, it } from "vitest";
import { koalaActivityDays } from "./koala-activity";

beforeAll(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
});

const now = new Date(2026, 10, 17, 15, 0);
const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).toISOString();

describe("koalaActivityDays", () => {
  it("puts the runs under today, yesterday and the date, in the order they come", () => {
    const rows = [
      { id: "a", updatedAt: at(17, 14) },
      { id: "b", updatedAt: at(17, 9) },
      { id: "c", updatedAt: at(16, 21) },
      { id: "d", updatedAt: at(12, 18) },
    ];
    const days = koalaActivityDays(rows, now);
    expect(days.map((day) => day.title)).toEqual(["Today", "Yesterday", "November 12"]);
    expect(days.map((day) => day.rows.map((row) => row.id))).toEqual([["a", "b"], ["c"], ["d"]]);
  });

  it("counts a time it cannot read as today and leaves no row out", () => {
    const days = koalaActivityDays([{ updatedAt: "not a date" }, { updatedAt: at(17, 1) }], now);
    expect(days).toHaveLength(1);
    expect(days[0]!.rows).toHaveLength(2);
  });

  it("gives nothing for no runs", () => {
    expect(koalaActivityDays([], now)).toEqual([]);
  });
});
