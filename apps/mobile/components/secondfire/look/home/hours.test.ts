import { expect, it } from "vitest";
import { phoneHours } from "./hours";

it("keeps the five hours within today, shows unknown starts as a point and clips real spans at the edge", () => {
  const now = (hour: number) => new Date(2027, 0, 12, hour, 20);
  expect(phoneHours([], now(0)).firstHour).toBe(0);
  expect(phoneHours([], now(23)).firstHour).toBe(19);
  const { lanes, current, firstHour } = phoneHours(
    [
      { botId: "outside", marks: [{ id: "past", kind: "done", label: "Past", from: 610 }] },
      { botId: "one", marks: [{ id: "letter", kind: "waiting", label: "Review", from: null }] },
      { botId: "two", marks: [{ id: "update", kind: "running", label: "Sending", from: 690 }] },
      {
        botId: "three",
        marks: [{ id: "schedule", kind: "planned", label: "Upcoming", from: 1020 }],
      },
      {
        botId: "four",
        marks: [{ id: "earlier", kind: "done", label: "Sent", since: 690, from: 780 }],
      },
    ],
    now(14),
  );
  expect(firstHour).toBe(12);
  expect(lanes.map((lane) => lane.botId)).toEqual(["one", "two", "four"]);
  expect(lanes[0]?.nearest).toMatchObject({ left: current, width: 0 });
  expect(lanes[1]?.nearest).toMatchObject({ left: 0, width: current });
  expect(lanes[2]?.nearest).toMatchObject({ left: 0, width: 20 });
});
