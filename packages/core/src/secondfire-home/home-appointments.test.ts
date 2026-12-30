import type { CalendarEntry } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { appointmentRange, appointmentSlots, homeAppointments } from "./home-appointments.js";

const at = (hours: number, minutes = 0) => new Date(2027, 0, 12, hours, minutes);
const event = (id: string, start: Date, end?: Date): CalendarEntry => ({
  id,
  title: id,
  source: "collection",
  startsAt: start.toISOString(),
  endsAt: end?.toISOString() ?? null,
  allDay: false,
  status: "planned",
  notes: null,
  editable: false,
  collectionId: null,
  recordId: null,
  routineId: null,
  botId: null,
  meetingSessionId: null,
});

it("uses the same local day for the read and timeline, clipping only observed spans", () => {
  const now = at(12);
  expect(appointmentRange(now)).toEqual({ from: at(0).toISOString(), to: at(24).toISOString() });
  expect(appointmentRange(now, true).to).toBe(at(48).toISOString());
  const entries = [
    event("tomorrow", at(24)),
    event("ended", at(-2), at(0)),
    event("evening", at(23), at(26)),
    event("morning", at(-1), at(1)),
    event("unknown end", at(13, 30)),
    { ...event("birthday", at(0), at(24)), allDay: true },
    { ...event("cancelled", at(9)), status: "cancelled" as const },
    { ...event("already in a bot row", at(11)), source: "routine" as const },
  ];
  expect(homeAppointments(entries, at(33)).map(({ id }) => id)).toEqual(["tomorrow", "evening"]);
  expect(
    homeAppointments(entries, now).map(({ id, from, until, continues }) => [
      id,
      from,
      until,
      continues,
    ]),
  ).toEqual([
    ["birthday", null, null, false],
    ["morning", 0, 60, true],
    ["unknown end", 810, null, false],
    ["evening", 1380, 1440, false],
  ]);
});

it("groups overlapping or close targets without removing a single appointment from the list", () => {
  const items = homeAppointments(
    [
      { ...event("A", at(9), at(10)), status: "done" },
      event("B", at(9, 45), at(10, 30)),
      event("C", at(10, 30)),
      event("D", at(10, 31)),
      event("E", at(11)),
    ],
    at(12),
  );
  expect(
    appointmentSlots(items, 10, 1440).map(({ from, until, count }) => [from, until, count]),
  ).toEqual([
    [540, 631, 4],
    [660, 660, 1],
  ]);
  expect(appointmentSlots(items, 10, 1440)[0]?.past).toBe(false);
  expect(items[1]).toMatchObject({ elapsed: true, done: false });
  expect(items[2]?.elapsed).toBe(false);
  expect(items[0]?.done).toBe(true);
  expect(items.map((item) => item.id)).toEqual(["A", "B", "C", "D", "E"]);
});

it("groups the final point when the two remaining labels cannot share the gap", () => {
  const items = homeAppointments(
    [event("Delivery", at(22), at(22, 30)), event("Closing", at(23, 55))],
    at(12),
  );
  expect(appointmentSlots(items, 60, 1440)).toMatchObject([{ count: 2, from: 1320, until: 1435 }]);
  expect(appointmentSlots(items, 40, 1440)).toHaveLength(2);
});
