// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  at,
  bot,
  endWindow,
  NOW,
  openApp,
  run,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);
const kit = bot("kit", "Orders");
const others = [bot("site", "Site"), bot("mail", "Mail"), bot("agenda", "Agenda")];
function work(ms = 25_000) {
  return {
    ...run(kit, "running", "Review the draft for 48 windows"),
    home: {
      startedAt: at(14),
      computer: false,
      progress: {
        unit: "rows" as const,
        done: 7,
        total: 20,
        expiresAt: new Date(NOW.getTime() + ms).toISOString(),
      },
    },
  };
}

it("retains a verified step until expiry and then shows elapsed time without polling", async () => {
  const server = standInServer({ bots: [kit, ...others], active: [work()] });
  await openApp("/app");
  await shows("Updating rows, 7 of 20");
  const bar = () => document.querySelector<HTMLElement>(".look-step-count i");
  expect(bar()?.style.width).toBe("35%");
  const reads = () => server.requests.filter((path) => path === "runs/list").length;
  const before = reads();
  await vi.advanceTimersByTimeAsync(25_200);
  await vi.waitFor(() => expect(bar()).toBeNull());
  expect(text()).not.toContain("7 of 20");
  expect(document.querySelector(".look-work-time time")?.getAttribute("datetime")).toBe(at(14));
  expect(reads()).toBe(before);
}, 15_000);

it("uses the same count next to one bot and keeps the original request in view", async () => {
  standInServer({ bots: [kit], active: [work()] });
  await openApp("/app");
  await shows("Review the draft for 48 windows", "Updating rows");
  expect(document.querySelector(".look-work .look-row-parts")?.textContent).toBe("7 of 20");
  expect(document.querySelector(".look-side-day")?.textContent).toContain("At work, 7 of 20");
  await vi.advanceTimersByTimeAsync(25_200);
  await vi.waitFor(() => expect(text()).not.toContain("7 of 20"));
  expect(document.querySelector(".look-work .look-step-count")).toBeNull();
}, 15_000);

it("keeps a number in the request separate from progress when offline or past the deadline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  standInServer({ bots: [kit, ...others], active: [work()] });
  await openApp("/app");
  await shows("Review the draft for 48 windows");
  expect(document.querySelector(".look-step-count")).toBeNull();
  expect(text()).not.toContain("7 of 20");
}, 15_000);
