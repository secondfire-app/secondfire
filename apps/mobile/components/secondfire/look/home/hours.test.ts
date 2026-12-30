import { expect, it } from "vitest";
import { hourPositions, phoneHours } from "./hours";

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

const at = (hour: number, minute: number) => phoneHours([], new Date(2027, 0, 12, hour, minute));

it("centers 20:44 over its lane and keeps only hours that clear the actual badge", () => {
  const { current } = at(20, 44);
  const sizes = { width: 354, title: 34, clock: 53, ticks: [16, 16, 16, 16] };
  const { clockLeft, tickLeft, stacked } = hourPositions(current, sizes);
  expect(stacked).toBe(false);
  expect(clockLeft + sizes.clock / 2).toBeCloseTo(36 + (318 * 164) / 300);
  expect(tickLeft.map((left) => left !== null)).toEqual([true, true, false, true]);
  // The same instant needs more space with minutes or a day period on the ticks.
  const wider = hourPositions(current, { ...sizes, ticks: [36, 36, 36, 36] });
  expect(wider.tickLeft[1]).toBeNull();
  expect(wider.clockLeft).toBe(clockLeft);
});

it("keeps the neighboring hour at 14:20 until enlarged type needs that space", () => {
  const { current } = at(14, 20);
  const normal = { width: 342, title: 34, clock: 53, ticks: [16, 16, 16, 16] };
  const large = { width: 342, title: 42, clock: 61, ticks: [20, 20, 20, 20] };
  expect(hourPositions(current, normal).tickLeft.map(Boolean)).toEqual([true, false, true, true]);
  expect(hourPositions(current, large).tickLeft.map(Boolean)).toEqual([true, false, false, true]);
});

it("moves the scale below the title and arrow at the edges without moving the time line", () => {
  const sizes = { width: 272, title: 75, clock: 100, ticks: [32, 32, 32, 32] };
  const start = hourPositions(at(0, 0).current, sizes);
  const end = hourPositions(at(23, 59).current, sizes);
  expect(start).toMatchObject({ stacked: true, line: 36, clockLeft: 0 });
  expect(end.stacked).toBe(true);
  expect(end.line).toBeCloseTo(272 - 236 / 300);
  expect(end.clockLeft + sizes.clock).toBe(sizes.width);
});

it("keeps the clock and visible ticks separate across hour changes and a change of width", () => {
  for (const width of [272, 382, 804]) {
    for (const [title, clock, tick] of [
      [35, 54, 16],
      [102, 158, 77],
    ] as const) {
      for (const minute of [
        0, 59, 60, 179, 180, 599, 600, 719, 720, 1259, 1260, 1319, 1320, 1439,
      ]) {
        const { current } = at(0, minute);
        const { clockLeft, tickLeft, stacked } = hourPositions(current, {
          width,
          title,
          clock,
          ticks: [tick, tick, tick, tick],
        });
        const spans = [[clockLeft, clockLeft + clock] as const];
        if (!stacked) spans.push([0, title], [width - 33, width]);
        for (const left of tickLeft) if (left !== null) spans.push([left, left + tick]);
        let edge = -4;
        for (const [left, right] of spans.sort(([a], [b]) => a - b)) {
          expect(left).toBeGreaterThanOrEqual(edge + 4);
          expect(right).toBeLessThanOrEqual(width);
          edge = right;
        }
      }
    }
  }
});
