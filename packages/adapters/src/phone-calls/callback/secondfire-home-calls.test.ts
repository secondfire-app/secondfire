import { expect, it } from "vitest";
import { callbackOutcome } from "./plan.js";

const start = "2030-01-03T09:00:00.000Z";
const schedule = {
  calendar: { source: "connected", accountId: "account", calendarId: "calendar" },
  timeZone: "Europe/Rome",
  minutes: 30,
  starts: [start],
};

it.each(["booked", "uncertain"])(
  "reports the follow-up separately when the booking is %s",
  (status) => {
    const state = {
      plan: { fields: [], schedule },
      facts: [],
      answers: [],
      human: true,
      optedOut: false,
      booking: { start, status },
    };
    const report = callbackOutcome(state);
    expect(report).toContain(status === "booked" ? "Booked" : "Booking uncertain");
    expect(report).toContain("Follow-up requested");
    expect(callbackOutcome({ ...state, optedOut: true })).not.toContain("Follow-up requested");
    expect(
      callbackOutcome({ ...state, booking: { ...state.booking, changeRequested: true } }),
    ).not.toContain("Follow-up requested");
  },
);
