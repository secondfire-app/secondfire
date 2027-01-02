import type { CompanyTotalsPage } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { companyActivity } from "./company-totals.js";

const day = "2027-01-12";
const firstSpace = {
  spaceId: "a",
  name: "Supplies",
  bots: 2,
  people: 2,
  today: 9,
  working: 1,
  automations: Array.from({ length: 14 }, (_, day) => (day === 8 ? 4 : 0)),
};
const first = {
  day,
  people: 3,
  spaces: [firstSpace],
  next: { scope: "scope", spaceId: "b" },
};
const second = { day, spaces: [{ ...firstSpace, spaceId: "b", name: "Office", today: 12 }] };

it("adds activity by local day and uses the distinct company headcount", async () => {
  const result = await companyActivity(async (cursor) => (cursor ? second : first));
  expect(result).toMatchObject({ day, people: 3, bots: 4, working: 2, today: 21 });
  expect(result?.automations[8]).toBe(8);
  expect(result?.spaces.map((s) => s.name)).toEqual(["Supplies", "Office"]);
});

it("never returns a partial or double count after a denial, midnight or repeated Space", async () => {
  const invalid: (CompanyTotalsPage | null)[] = [
    null,
    { ...second, day: "2027-01-13" },
    { day, spaces: [firstSpace] },
  ];
  for (const result of invalid) {
    expect(await companyActivity(async (cursor) => (cursor ? result : first))).toBeNull();
  }
});
