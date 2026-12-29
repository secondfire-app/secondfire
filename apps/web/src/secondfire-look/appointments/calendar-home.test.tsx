// @vitest-environment jsdom
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  at,
  bot,
  endWindow,
  openApp,
  press,
  run,
  shows,
  standInServer,
  startWindow,
  text,
  USER,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);

const shop = bot("quotes", "Quotes");
const appointment = (title: string, start: number, end?: number, source = "collection") => ({
  id: title,
  title,
  source,
  startsAt: at(start),
  endsAt: end === undefined ? null : at(end),
  status: "planned",
});

function calendar(many = false) {
  const server = standInServer({
    bots: many ? [shop, bot("mail", "Mail"), bot("studio", "Studio")] : [shop],
    account: { labs: ["calendar"] },
    labsAvailable: ["dashboard", "calendar"],
    recent: [run(shop, "completed", "Review the plan", at(12))],
  });
  server.answers["meetingCalendar/status"] = ({ includeConnection }) => ({
    available: true,
    connected: !!includeConnection,
  });
  return server;
}

it.each([false, true])(
  "keeps appointment times on a network failure but forgets them on a refusal (large team %s)",
  async (many) => {
    const server = calendar(many);
    server.answers["calendar/range"] = () => [appointment("Walkthrough", 16, 17)];
    await openApp("/app");
    await shows("Walkthrough");
    server.answers["calendar/range"] = () => {
      throw new TypeError("Failed to fetch");
    };
    server.signal({ type: "collections" });
    await shows("Not up to date");
    expect(text()).toContain("Walkthrough");
    server.answers["calendar/range"] = () => {
      throw new Error("Access removed");
    };
    server.signal({ type: "collections" });
    await vi.waitFor(() => expect(text()).not.toContain("Walkthrough"));
    expect(text()).not.toContain("data from");
    const prior = server.requests.filter((path) => path === "calendar/range").length;
    server.answers["calendar/range"] = () => {
      throw new TypeError("Failed to fetch");
    };
    server.signal({ type: "collections" });
    await vi.waitFor(() =>
      expect(server.requests.filter((path) => path === "calendar/range").length).toBeGreaterThan(
        prior,
      ),
    );
    expect(text()).not.toContain("Walkthrough");
  },
  15000,
);

it("distinguishes loading, a connected external calendar and an empty local day without fetching provider events", async () => {
  const server = calendar();
  const read = deferred<unknown[]>();
  server.answers["calendar/range"] = () => read.promise;
  await openApp("/app");
  await shows("Review the plan");
  const side = () => document.querySelector(".look-side-day")?.textContent;
  expect(side()).toContain("Loading appointments");
  read.resolve([]);
  await shows("Nothing on the Secondfire calendar");
  expect(side()).toContain("Your external calendar is connected");
  expect(server.requests).not.toContain("meetingCalendar/upcoming");
}, 15000);

it("shows the actual end on both sides of midnight instead of assuming a job has already started", async () => {
  const server = calendar();
  server.answers["calendar/range"] = () => [
    appointment("Night shift", -2, 6),
    appointment("Delivery", 23, 25),
  ];
  await openApp("/app");
  await shows("Night shift", "Delivery");
  const times = Array.from(
    document.querySelectorAll('.look-side-day [data-state="appointment"] time'),
    (item) => item.textContent,
  );
  expect(times).toEqual(["Until 6:00 AM", "11:00 PM", "Until 1:00 AM"]);
  expect(
    document.querySelector('.look-side-day [data-state="appointment"]')?.getAttribute("data-past"),
  ).toBe("true");
}, 15000);

it("names a scheduled meeting and uses the platform label only on the matching calendar source", async () => {
  const server = calendar();
  server.answers["calendar/range"] = () => [
    appointment("Meeting (google_meet)", 15, 16, "meeting"),
    appointment("Scheduled meeting", 17, undefined, "meeting_booking"),
    appointment("Meeting (zoom)", 18, 19),
    appointment("Meeting (unknown_origin)", 20, 21, "meeting"),
  ];
  await openApp("/app");
  await shows("Meeting (zoom)");
  expect(text()).toContain("Meeting on Google Meet");
  expect(text()).toContain("Scheduled meeting");
  expect(text()).not.toContain("google_meet");
  expect(text()).not.toContain("unknown_origin");
}, 15000);

it("names the calendar in the greeting and groups adjacent short marks with their interval", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1200);
  const server = calendar(true);
  server.answers["calendar/range"] = () =>
    Array.from({ length: 20 }, (_, i) => ({
      ...appointment(`Visit ${i}`, 8),
      startsAt: at(8, i * 30),
      endsAt: at(8, i * 30 + 15),
    }));
  await openApp("/app");
  await shows("Appointments");
  await vi.waitFor(() =>
    expect(document.querySelectorAll(".look-appointment").length).toBeGreaterThan(0),
  );
  const marks = document.querySelectorAll(".look-appointment");
  expect(marks).toHaveLength(1);
  expect(marks[0]?.getAttribute("aria-label")).toMatch(/8:00 AM.*5:45 PM.*20 appointments/);
  expect(document.querySelector("h1")?.textContent).toContain("Secondfire calendar");
}, 15000);

it("keeps the day when an appointment is its only entry for three bots", async () => {
  const server = calendar(true);
  server.answers["runs/list"] = () => ({ runs: [] });
  const read = deferred<unknown[]>();
  server.answers["calendar/range"] = () => read.promise;
  await openApp("/app");
  const day = () => document.querySelector(".look-day")?.textContent ?? "";
  await vi.waitFor(() => expect(day()).toContain("Loading appointments"));
  read.resolve([appointment("Customer visit", 16, 17)]);
  await shows("Next in the Secondfire calendar");
  await vi.waitFor(() => expect(day()).toContain("Customer visit"));
  server.answers["calendar/range"] = () => {
    throw new TypeError("Failed to fetch");
  };
  server.signal({ type: "collections" });
  await vi.waitFor(() => expect(day()).toContain("Not up to date"));
  expect(day()).toContain("Customer visit");
  server.answers["calendar/range"] = () => {
    throw new Error("Access removed");
  };
  server.signal({ type: "collections" });
  await vi.waitFor(() => expect(day()).toContain("Load appointments again"));
  expect(day()).not.toContain("Customer visit");
}, 15_000);

it("lets the owner hide and restore a day made up of appointments alone", async () => {
  const server = calendar(true);
  server.answers["runs/list"] = () => ({ runs: [] });
  server.answers["calendar/range"] = () => [appointment("Customer visit", 16, 17)];
  const key = `secondfire.tiles.${JSON.stringify([USER, "org"])}`;
  localStorage.setItem(key, JSON.stringify({ show: { day: false } }));
  await openApp("/app");
  await shows("Next in the Secondfire calendar", "Customize");
  expect(document.querySelector(".look-day")).toBeNull();
  press("Customize");
  await shows("The day");
  const day = document.querySelector<HTMLButtonElement>('[role="switch"][aria-label="The day"]')!;
  expect(day.getAttribute("aria-checked")).toBe("false");
  day.click();
  await shows("Customer visit");
  expect(document.querySelector(".look-day .look-appointments")?.textContent).toContain(
    "Customer visit",
  );
  day.click();
  await vi.waitFor(() => expect(document.querySelector(".look-day")).toBeNull());
}, 15_000);
