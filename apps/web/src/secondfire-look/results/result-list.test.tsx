// @vitest-environment jsdom
import type { HomeResult } from "@secondfire/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  at,
  bot,
  endWindow,
  openApp,
  part,
  press,
  run,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);
const quotes = bot("quotes", "Quotes");
const company = [quotes, bot("site", "Site"), bot("agenda", "Agenda")];
const item = (runId: string, label: string, automated = false): HomeResult => ({
  runId,
  label,
  botId: quotes.id,
  threadId: "thread-quotes",
  messageId: `reply-&${runId}`,
  groupId: null,
  automated,
  completedAt: at(12),
});
const day = "2027-01-12";
const first = item("first", "Check quote 14");
const last = item("second", "Check quote 15");
const totals = { today: 2, automations: [1, 3, 4, 0, 1, 1, 1, 1, 2, 0, 0, 0, 0, 0] };

it("opens the whole day on demand with multiple jobs in one chat and jumps to each reply", async () => {
  const server = standInServer({ bots: company });
  server.answers["runs/homeResults"] = ({ before }) =>
    before
      ? { day, items: [last] }
      : {
          day,
          totals,
          items: [first],
          before: { runId: first.runId, completedAt: first.completedAt },
        };
  await openApp("/app");
  await shows("Jobs finished today", "Check quote 14", "Completed automations");
  expect(server.requests.filter((path) => path === "runs/homeResults")).toHaveLength(1);
  expect(document.querySelector(".look-week [data-today]")?.getAttribute("aria-label")).toContain(
    "this week 2, last week 3",
  );
  const count = document.querySelector<HTMLButtonElement>(".look-head button[data-finished]");
  expect(count?.textContent).toBe("2 finished today");
  count?.click();
  const list = await part("home-list-finished");
  expect(list.textContent).not.toContain("Check quote 15");
  press("Show older jobs");
  await shows("Check quote 15");
  expect([...list.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual([
    "/app/quotes?m=reply-%26first",
    "/app/quotes?m=reply-%26second",
  ]);
  await vi.waitFor(() => expect(document.activeElement).toBe(list.querySelectorAll("a")[1]));
  expect(server.requests.some((path) => path.startsWith("threads/"))).toBe(false);
}, 15000);

it.each(["thisWeek", "lastWeek"] as const)(
  "opens only %s when its number is chosen",
  async (week) => {
    const server = standInServer({ bots: company });
    server.answers["runs/homeResults"] = ({ automations }) =>
      automations
        ? {
            day,
            items: [
              item(
                "batch",
                automations === "thisWeek" ? "This week's reminder" : "Last week's reminder",
                true,
              ),
            ],
          }
        : { day, totals, items: [first, last] };
    await openApp("/app");
    await shows("Completed automations");
    const controls = document.querySelectorAll<HTMLButtonElement>(".look-week-total button");
    controls[week === "thisWeek" ? 0 : 1]!.click();
    const list = await part(`home-list-${week}`);
    await vi.waitFor(() =>
      expect(list.textContent).toContain(
        week === "thisWeek" ? "This week's reminder" : "Last week's reminder",
      ),
    );
    expect(list.textContent).not.toContain("Check quote 14");
  },
  15000,
);

it("clears every authorized title and both counts when access is revoked", async () => {
  const server = standInServer({ bots: company });
  server.answers["runs/homeResults"] = () => ({ day, totals, items: [first, last] });
  await openApp("/app");
  await shows("Check quote 14", "Completed automations");
  server.answers["runs/homeResults"] = () => {
    throw new Error("forbidden");
  };
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(text()).not.toContain("Check quote 14"));
  expect(text()).not.toContain("Completed automations");
  expect(text()).not.toContain("Jobs finished today");
}, 15000);

it("shows several results for a single bot instead of repeating its latest preview", async () => {
  const server = standInServer({
    bots: [quotes],
    recent: [run(quotes, "completed", "Older preview", at(12))],
  });
  server.answers["runs/homeResults"] = () => ({ day, totals, items: [first, last] });
  await openApp("/app");
  await shows("Check quote 14", "Check quote 15");
  expect(document.querySelectorAll(".look-done a")).toHaveLength(2);
  expect(document.querySelector(".look-done")?.textContent).not.toContain("Older preview");
}, 15000);
