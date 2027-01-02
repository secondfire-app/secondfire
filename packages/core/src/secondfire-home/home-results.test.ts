import type { HomeResult } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { resultHighlights, resultPages, resultWeeks } from "./home-results.js";

it("compares the same weekdays and keeps today's marker on its local date", () => {
  const counts = [23, 22, 21, 24, 26, 8, 7, 24, 14, 0, 0, 0, 0, 0];
  const week = resultWeeks("2027-01-12", counts);
  expect(week).toMatchObject({ thisWeek: 38, lastWeek: 131, today: 1, max: 26 });
  expect(week.days[1]).toEqual({ done: 14, previous: 22, today: true });
  expect(resultWeeks("2026-03-29", Array(14).fill(0)).days.at(-1)?.today).toBe(true);
  expect(resultWeeks("2026-03-30", Array(14).fill(0)).days[0]?.today).toBe(true);
});

it("drops the entire list on denial or a day change and merges each run only once", () => {
  const job = {
    runId: "a",
    botId: "b",
    threadId: "c",
    groupId: null,
    label: "First",
    automated: false,
    completedAt: "2026-04-04T12:00:00Z",
  } satisfies HomeResult;
  const page = { day: "2026-04-04", items: [job] };
  expect(resultPages([page, null])).toBeNull();
  const tomorrow = { day: "2026-04-05", items: [{ ...job, label: "Tomorrow" }] };
  expect(resultPages([page, tomorrow])).toMatchObject({ dayChanged: true, items: [job] });
  expect(resultPages([page, tomorrow, null])).toBeNull();
  expect(
    resultPages([
      page,
      {
        ...page,
        items: [
          { ...job, label: "Update" },
          { ...job, runId: "d" },
        ],
      },
    ])?.items.map((r) => r.label),
  ).toEqual(["Update", "First"]);
});

it("gives a busy job one preview without guessing from digits or grouping different chats", () => {
  const row = (id: string, label: string, threadId = "quotes"): HomeResult => ({
    runId: id,
    botId: "b",
    threadId,
    groupId: null,
    label,
    completedAt: "2026-04-04T12:00:00Z",
    automated: false,
  });
  const rows = [
    row("a", "100 doors"),
    row("b", "Visits"),
    row("c", "Visits", "other"),
    row("d", "Quote"),
    { ...row("e", "Quote"), automated: true },
    row("f", "Prices"),
    row("g", "Prices"),
  ];
  expect(resultHighlights(rows, 2).map((job) => job.runId)).toEqual(["d", "f"]);
  expect(resultHighlights(rows, 4).map((job) => job.runId)).toEqual(["a", "b", "d", "f"]);
  expect(rows).toHaveLength(7);
});
