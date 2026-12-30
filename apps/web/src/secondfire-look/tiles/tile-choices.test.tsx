// @vitest-environment jsdom
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  at,
  bot,
  card,
  endWindow,
  openApp,
  press,
  routine,
  run,
  shows,
  standInServer,
  startWindow,
  text,
  USER,
} from "../look.test-support";

beforeEach(() => {
  startWindow();
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1300);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(280);
});
afterEach(endWindow);

const shop = bot("shop", "Shop");
const sales = bot("sales", "Sales");
const team = [shop, sales, bot("warehouse", "Warehouse")];
const storage = `secondfire.tiles.${JSON.stringify([USER, "org"])}`;
const morning = {
  bots: team,
  cards: [card(shop, "Approve the quote")],
  active: [
    { ...run(sales, "running", "Check the order"), home: { startedAt: at(14), computer: false } },
  ],
  recent: [run(shop, "completed", "New prices", at(11))],
  routines: {
    shop: [routine("list", "Update the catalog", at(17)), routine("send", "Send orders", at(34))],
  },
};

it("places automations before the computer and splits a wide last tile into two days", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1810);
  standInServer(morning);
  const agenda = () =>
    document.querySelector('[aria-label="All automations"]')!.closest("section")!;
  await openApp("/app");
  await shows("At the computer", "Update the catalog", "Send orders");
  expect(agenda().nextElementSibling).toBe(document.querySelector(".look-computers"));
  // The short row has room for tomorrow only if the tile uses both columns.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(96);
  localStorage.setItem(
    storage,
    JSON.stringify({ order: ["working", "finished", "computers", "automations"] }),
  );
  await openApp("/app");
  await shows("At the computer", "Update the catalog", "Send orders");
  expect(agenda().textContent).toContain("Send orders");
  expect(agenda().querySelector("h3")?.textContent).toBe("Tomorrow");
}, 15_000);

it("lets someone hide an idle computer before its first job arrives", async () => {
  const server = standInServer(morning);
  await openApp("/app");
  await shows("Customize", "Check the order", "Approve the quote");
  expect(document.querySelector(".look-computers")).toBeNull();
  press("Customize");
  await shows("At the computer");
  const button = document.querySelector<HTMLElement>(
    '[role="switch"][aria-label="At the computer"]',
  )!;
  expect(button.getAttribute("aria-checked")).toBe("true");
  expect(button.closest("fieldset")?.textContent).toContain("when needed");
  button.click();
  await vi.waitFor(() => expect(button.getAttribute("aria-checked")).toBe("false"));
  server.answers["runs/list"] = ({ filter }) => ({
    runs:
      filter === "active"
        ? [
            {
              ...run(sales, "running", "Open the catalog"),
              home: { startedAt: at(14), computer: true },
            },
          ]
        : morning.recent,
  });
  server.signal({ type: "runs" });
  await shows("Open the catalog");
  expect(document.querySelector(".look-computers")).toBeNull();
}, 15_000);

it("keeps decisions visible while the company loads without flashing hidden work", async () => {
  const server = standInServer(morning);
  const company = deferred<{ activeOrganizationId: string; organizations: never[] }>();
  server.answers["organizations/list"] = () => company.promise;
  localStorage.setItem(storage, JSON.stringify({ show: { working: false, day: false } }));
  await openApp("/app");
  await shows("Approve the quote", "1 at work");
  expect(text()).not.toContain("Check the order");
  expect(document.querySelector(".look-day")).toBeNull();
  company.resolve({ activeOrganizationId: "org", organizations: [] });
  await shows("Customize", "New prices");
  expect(text()).not.toContain("Check the order");
  expect(document.querySelector(".look-day")).toBeNull();
}, 15_000);

it("falls back to the initial layout on a failed company read without saving over anyone", async () => {
  const server = standInServer(morning);
  localStorage.setItem(storage, JSON.stringify({ show: { working: false, day: false } }));
  server.answers["organizations/list"] = () => {
    throw new Error("Company unavailable");
  };
  await openApp("/app");
  await shows("Approve the quote", "Check the order", "New prices", "Update the catalog");
  expect(document.querySelector(".look-day")).not.toBeNull();
  expect(document.querySelector(".look-customize")).toBeNull();
  expect(JSON.parse(localStorage.getItem(storage)!).show.day).toBe(false);
}, 15_000);

it("offers to restore tiles when all are hidden and there is no requests page", async () => {
  standInServer({ ...morning, labsAvailable: [] });
  localStorage.setItem(
    storage,
    JSON.stringify({
      show: { working: false, finished: false, automations: false, computers: false, day: false },
    }),
  );
  await openApp("/app");
  await shows("Customize", "1 at work");
  expect(document.querySelector(".look-needs")).toBeNull();
  expect(text()).toContain("All tiles are hidden");
  press("Show tiles");
  await shows("New prices", "Update the catalog");
  expect(document.querySelector(".look-day")).not.toBeNull();
}, 15_000);

it("keeps every choice when switches are pressed before the next paint", async () => {
  standInServer(morning);
  await openApp("/app");
  await shows("Customize", "Check the order", "New prices");
  press("Customize");
  await shows("At the computer");
  const switches = document.querySelectorAll<HTMLButtonElement>(".look-tiles-menu [role=switch]");
  const working = switches[0]!;
  const finished = switches[1]!;
  finished.focus();
  // A browser may wait for a later frame to capture a view transition. Saving cannot wait for it.
  Object.defineProperty(document, "startViewTransition", {
    configurable: true,
    value: (commit: () => void) => queueMicrotask(commit),
  });
  try {
    working.click();
    finished.click();
    const saved = () => JSON.parse(localStorage.getItem(storage) ?? "{}").show;
    expect(saved()).toEqual({ working: false, finished: false });
    working.click();
    working.click();
    expect(saved()).toEqual({ working: false, finished: false });
    expect(document.activeElement).toBe(finished);
    expect(finished.isConnected).toBe(true);
  } finally {
    Reflect.deleteProperty(document, "startViewTransition");
  }
}, 15_000);

it("leaves a place for tiles without a queue and stops waiting if the company stalls", async () => {
  const server = standInServer({ ...morning, labsAvailable: [] });
  const company = deferred<{ activeOrganizationId: string; organizations: never[] }>();
  server.answers["organizations/list"] = () => company.promise;
  await openApp("/app");
  await shows("1 at work");
  expect(document.querySelector(".look-grid[aria-busy=true] .look-bones")).not.toBeNull();
  expect(text()).not.toContain("Check the order");
  await vi.advanceTimersByTimeAsync(30_000);
  await shows("Check the order", "New prices");
  expect(document.querySelector(".look-customize")).toBeNull();
  expect(localStorage.getItem(storage)).toBeNull();
  company.resolve({ activeOrganizationId: "org", organizations: [] });
  await shows("Customize");
}, 15_000);

it("explains which enabled tile needs more room and clears the hint when space opens", async () => {
  const server = standInServer({
    ...morning,
    active: [
      { ...run(sales, "running", "Check the order"), home: { startedAt: at(14), computer: true } },
    ],
  });
  server.answers["runs/homeResults"] = () => ({
    day: "2027-01-12",
    totals: { today: 1, automations: Array(14).fill(1) },
    items: [
      {
        runId: "one",
        label: "Delivery",
        botId: shop.id,
        threadId: "shop",
        groupId: null,
        automated: true,
        completedAt: at(12),
      },
    ],
  });
  await openApp("/app");
  await shows("Customize", "Delivery", "Completed automations", "At the computer");
  expect(document.querySelector('[aria-label="All automations"]')).toBeNull();
  press("Customize");
  await shows("Today's automations");
  const timer = document.querySelector<HTMLButtonElement>(
    `[role="switch"][aria-label="Today's automations"]`,
  )!;
  expect(timer.getAttribute("aria-checked")).toBe("true");
  expect(timer.closest("fieldset")?.textContent).toContain("Needs a wider window");
  const hint = timer.getAttribute("aria-describedby");
  expect(hint && document.getElementById(hint)?.textContent).toContain("Needs a wider window");
  document
    .querySelector<HTMLButtonElement>('[role="switch"][aria-label="Completed automations"]')!
    .click();
  await vi.waitFor(() =>
    expect(document.querySelector('[aria-label="All automations"]')).not.toBeNull(),
  );
  expect(timer.hasAttribute("aria-describedby")).toBe(false);
  expect(timer.getAttribute("aria-checked")).toBe("true");
}, 15000);
