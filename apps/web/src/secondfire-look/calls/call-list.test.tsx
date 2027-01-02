// @vitest-environment jsdom
import type { HomeCall } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  at,
  bot,
  endWindow,
  openApp,
  part,
  press,
  routine,
  run,
  SPACE,
  SPACE_KEY,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);
const quotes = bot("quotes", "Quotes");
const company = [quotes, bot("agenda", "Agenda"), bot("site", "Site")];

function phone(
  label: string,
  status: HomeCall["status"],
  extras: Partial<HomeCall> = {},
): HomeCall {
  const live = status === "connected" || status === "dialing" || status === "on_hold";
  return {
    callId: label.toLowerCase(),
    messageId: `message+${label}`,
    threadId: quotes.threadId,
    runId: `run-${quotes.id}`,
    botId: quotes.id,
    groupId: null,
    label,
    goal: "Choose a day",
    status,
    createdAt: at(12),
    ...(live ? {} : { endedAt: at(12, 5) }),
    ...extras,
  };
}

it("keeps a callback and the weekly chart visible together in a four-tile window", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1300);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(200);
  const server = standInServer({
    bots: company,
    active: [run(company[1]!, "running", "Check dates")],
    routines: { site: [routine("publish", "Publish prices", at(17))] },
  });
  server.answers["phoneCalls/home"] = () => ({ calls: [phone("Nova", "follow_up")] });
  server.answers["runs/homeResults"] = () => ({
    day: "2027-01-12",
    totals: { today: 1, automations: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0] },
    items: [
      {
        runId: "quote",
        botId: quotes.id,
        threadId: quotes.threadId,
        groupId: null,
        messageId: "reply",
        label: "Prepare quote",
        automated: true,
        completedAt: at(12),
      },
    ],
  });
  await openApp("/app");
  await shows("Check dates", "Prepare quote", "Completed automations");
  await vi.waitFor(() =>
    expect(document.querySelector(".look-calls")?.textContent ?? "").toContain("Nova"),
  );
  expect(document.querySelector(".look-grid")?.getAttribute("data-tiles")).toBe("4");
});

it("opens the caller's card, counts only real follow-ups and marks one with one write", async () => {
  const server = standInServer({ bots: company });
  let calls = [
    phone("Nova", "follow_up"),
    phone("River", "change", { groupId: "sales" }),
    phone("Mica", "no_answer"),
  ];
  server.answers["phoneCalls/home"] = () => ({ calls });
  server.answers["phoneCalls/finishFollowUp"] = ({ callId }) => {
    calls = calls.filter((call) => call.callId !== callId);
    return true;
  };
  const address = await openApp("/app");
  await shows("Nova");
  expect(server.requests).not.toContain("phoneCalls/homeAvailable");
  const tile = document.querySelector(".look-calls");
  expect(tile?.querySelector("header b")?.textContent).toBe("2");
  expect(tile?.querySelector("li a")?.getAttribute("href")).toBe("/app/quotes?m=message%2BNova");
  press("Calls");
  const list = await part("home-list-calls");
  await shows("Mica", "River");
  expect(list.querySelector("li:nth-child(2) a")?.getAttribute("href")).toBe(
    "/app/g/sales?m=message%2BRiver",
  );
  expect(address()).toBe("/app?calls");
  expect(list.querySelectorAll("button[aria-label^='Mark the call']")).toHaveLength(2);
  const mark = list.querySelector<HTMLButtonElement>("button[aria-label*='Nova']")!;
  mark.click();
  mark.click();
  await shows("Call marked as done");
  expect(server.calls.filter(({ path }) => path === "phoneCalls/finishFollowUp")).toEqual([
    { path: "phoneCalls/finishFollowUp", space: SPACE },
  ]);
  expect(text()).not.toContain("Nova");
  expect(list.textContent).toContain("Mica");
  expect(server.requests).not.toContain("phoneCalls/transcript");
  expect(server.requests).not.toContain("phoneCalls/end");
});

it("reacts to this caller's signal and a new Space block, then clears the list on refusal", async () => {
  const server = standInServer({ bots: company });
  server.answers["phoneCalls/home"] = () => ({ calls: [phone("Nova", "follow_up")] });
  await openApp("/app?calls");
  const list = await part("home-list-calls");
  await shows("Nova");
  server.answers["phoneCalls/home"] = () => ({ calls: [phone("River", "busy")] });
  server.signal({ type: "homeCalls" });
  await vi.waitFor(() => expect(list.textContent).toContain("River"));
  expect(list.textContent).not.toContain("Nova");
  expect(document.querySelector(".look-calls")).toBeNull();
  server.answers["phoneCalls/home"] = () => {
    throw new Error("forbidden");
  };
  server.signal({ type: "phoneBlocks" });
  await shows("Calls are unavailable in this Space.");
  expect(text()).not.toContain("River");
  expect(list.querySelector("a")?.getAttribute("href")).toBe("/app?settings=voice");
});

it("ages out unanswered attempts on an open page without losing explicit follow-ups or rereading calls", async () => {
  const server = standInServer({ bots: company });
  const endedAt = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000 + 30_000).toISOString();
  server.answers["phoneCalls/home"] = () => ({
    calls: [
      phone("Keep", "follow_up", { endedAt }),
      phone("Attempt", "no_answer", { endedAt }),
      phone("Busy number", "busy", { endedAt }),
    ],
  });
  await openApp("/app?calls");
  const list = await part("home-list-calls");
  await shows("Busy number");
  expect(list.textContent).toContain("Attempt");
  const reads = () => server.calls.filter(({ path }) => path === "phoneCalls/home").length;
  const before = reads();
  vi.advanceTimersByTime(120_000);
  await vi.waitFor(() => expect(list.textContent).not.toContain("Busy number"));
  expect(list.textContent).not.toContain("Attempt");
  expect(list.textContent).toContain("Keep");
  expect(reads()).toBe(before);
});

it("shows one row and a wave only after a connection, with the time from the connection", async () => {
  const job = run(quotes, "running", "Draft the quote");
  const server = standInServer({ bots: company, active: [job] });
  let call = phone("River", "dialing");
  server.answers["phoneCalls/home"] = () => ({ calls: [call] });
  await openApp("/app?calls");
  const list = await part("home-list-calls");
  await shows("Calling River");
  expect(list.querySelector(".look-wave")).toBeNull();
  expect(list.querySelector("time")).toBeNull();
  call = phone("River", "connected", { connectedAt: at(13) });
  server.signal({ type: "homeCalls" });
  await shows("On the phone with River");
  expect(list.querySelector("time")?.dateTime).toBe(at(13));
  expect(list.querySelector("time")?.textContent).toMatch(/^96:0\d$/);
  expect(list.querySelector(".look-wave")).not.toBeNull();
  const rows = document.querySelectorAll(".look-grid .look-row[href*='message%2BRiver']");
  expect(rows).toHaveLength(1);
  expect(rows[0]?.closest("ul")?.children).toHaveLength(1);
  call = phone("River", "on_hold", { connectedAt: at(13) });
  server.signal({ type: "homeCalls" });
  await shows("River is on hold");
  expect(list.querySelector(".look-wave")).toBeNull();
});

it("keeps a follow-up reachable with just one bot and opens the same calls view", async () => {
  const server = standInServer({ bots: [quotes] });
  server.answers["phoneCalls/home"] = () => ({ calls: [phone("Mica", "change")] });
  await openApp("/app");
  await shows("To call back");
  press("To call back");
  const list = await part("home-list-calls");
  expect(list.textContent).toContain("Mica");
});

it.each(["/app", "/app/quotes"])(
  "does not read phone data with the original look at %s",
  async (path) => {
    const server = standInServer({ bots: company });
    startWindow("current");
    await openApp(path);
    await vi.waitFor(() => expect(server.requests).toContain("notifications/subscribe"));
    expect(server.requests).not.toContain("phoneCalls/home");
    expect(server.requests).not.toContain("phoneCalls/homeAvailable");
  },
);

it("lets the owner hide and restore a callback without losing the phone list", async () => {
  const server = standInServer({ bots: company });
  server.answers["phoneCalls/home"] = () => ({ calls: [phone("Nova", "follow_up")] });
  await openApp("/app");
  await shows("Nova", "Customize");
  press("Customize");
  await shows("The day");
  const choice = document.querySelector<HTMLButtonElement>(
    '[role=switch][aria-label="To call back"]',
  )!;
  expect(choice.getAttribute("aria-checked")).toBe("true");
  choice.click();
  await vi.waitFor(() => expect(document.querySelector(".look-calls")).toBeNull());
  await openApp("/app?calls");
  const list = await part("home-list-calls");
  await vi.waitFor(() => expect(list.textContent).toContain("Nova"));
  await openApp("/app");
  await shows("Customize");
  expect(document.querySelector(".look-calls")).toBeNull();
  press("Customize");
  await shows("The day");
  document.querySelector<HTMLButtonElement>('[role=switch][aria-label="To call back"]')!.click();
  await shows("Nova");
  expect(document.querySelector(".look-calls")?.textContent).toContain("Nova");
}, 15_000);

it.each([
  { enabled: true, selected: null },
  { enabled: false, selected: SPACE },
])(
  "checks outbound access on a direct chat load without opening the list (available: $enabled)",
  async ({ enabled, selected }) => {
    if (selected) localStorage.setItem(SPACE_KEY, selected);
    const server = standInServer({ bots: company, account: { phoneCallsEnabled: !enabled } });
    const access = deferred<boolean>();
    server.answers["phoneCalls/homeAvailable"] = () => access.promise;
    server.answers["phoneCalls/home"] = () =>
      enabled ? { calls: [phone("Nova", "follow_up")] } : null;
    const address = await openApp("/app/quotes");
    const bar = await part("look-bar");
    await shows("Phone");
    const phoneLink = () => bar.querySelector('[aria-label="Calls"]');
    expect(phoneLink()?.getAttribute("title")).not.toBe("Set up the voice for calls");
    await vi.waitFor(() => expect(server.requests).toContain("phoneCalls/homeAvailable"));
    access.resolve(enabled);
    await vi.waitFor(() =>
      expect(phoneLink()?.getAttribute("title")).toBe(
        enabled ? "Calls" : "Set up the voice for calls",
      ),
    );
    expect(server.calls.filter(({ path }) => path.startsWith("phoneCalls/"))).toEqual([
      { path: "phoneCalls/homeAvailable", space: selected },
    ]);
    press("Calls");
    await vi.waitFor(() =>
      expect(address()).toBe(enabled ? "/app?calls" : "/app/quotes?settings=voice"),
    );
    if (enabled) {
      await part("home-list-calls");
      await shows("Nova");
    } else {
      expect(server.requests).not.toContain("phoneCalls/home");
    }
  },
  15_000,
);

it("updates the phone destination in an open chat when access changes", async () => {
  const server = standInServer({ bots: company });
  await openApp("/app/quotes");
  const bar = await part("look-bar");
  const title = () => bar.querySelector('[aria-label="Calls"]')?.getAttribute("title");
  await vi.waitFor(() => expect(title()).toBe("Set up the voice for calls"));
  server.answers["phoneCalls/homeAvailable"] = () => true;
  server.signal({ type: "capabilities" });
  await vi.waitFor(() => expect(title()).toBe("Calls"));
  expect(server.requests).not.toContain("phoneCalls/home");
}, 15_000);

it("keeps the voice settings destination and description when this Space has no outbound phone service", async () => {
  const server = standInServer({ bots: company, account: { phoneCallsEnabled: true } });
  server.answers["phoneCalls/home"] = () => null;
  const address = await openApp("/app");
  const bar = await part("look-bar");
  await vi.waitFor(() => expect(server.requests).toContain("phoneCalls/home"));
  await shows("Phone");
  const phone = bar.querySelector('[aria-label="Calls"]');
  expect(phone?.getAttribute("title")).toBe("Set up the voice for calls");
  press("Calls");
  await vi.waitFor(() => expect(address()).toBe("/app?settings=voice"));
  expect(document.querySelector('[data-testid="home-list-calls"]')).toBeNull();
});

it("shows reversing marks in the caller, reason, live connection and accessible action name", async () => {
  const server = standInServer({ bots: company });
  const calls = (
    ["follow_up", "busy", "no_answer", "change", "connected", "dialing", "on_hold"] as const
  ).map((status, i) =>
    phone(`Name${i}\u202eelaD`, status, {
      goal: `Order${i}\u206723`,
      botId: i === 4 ? "missing" : quotes.id,
      callId: `call-${i}`,
      messageId: `msg-${i}`,
    }),
  );
  server.answers["phoneCalls/home"] = () => ({ calls });
  await openApp("/app?calls");
  const list = await part("home-list-calls");
  await shows("Name6");
  expect(list.textContent).not.toMatch(/[\u202e\u2067]/u);
  for (const i of calls.keys()) expect(list.textContent).toContain(`Name${i}\\u{202e}elaD`);
  for (const i of [0, 1, 2, 3]) expect(list.textContent).toContain(`Order${i}\\u{2067}23`);
  const mark = list.querySelector("button[aria-label^='Mark the call']");
  expect(mark?.getAttribute("aria-label")).toBe("Mark the call with Name0\\u{202e}elaD as done");
});

it("finishes an open read through call signals and then catches up once", async () => {
  const server = standInServer({ bots: company });
  const last = deferred();
  const pages: number[] = [];
  server.answers["phoneCalls/home"] = async ({ before }) => {
    pages.push(before ? 2 : 1);
    if (pages.length === 1)
      return {
        calls: [phone("Page one", "follow_up")],
        before: { callId: "old", createdAt: at(12) },
      };
    if (before) await last.promise;
    return { calls: [phone(before ? "Page two" : "Latest", "follow_up")] };
  };
  await openApp("/app?calls");
  await vi.waitFor(() => expect(pages).toContain(2));
  const reads = () => server.requests.filter((p) => p === "dashboard/list").length;
  const count = reads();
  for (let i = 0; i < 5; i++) server.signal({ type: "homeCalls" });
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(reads()).toBeGreaterThan(count));
  last.resolve();
  await shows("Latest");
  expect(pages).toEqual([1, 2, 1]);
}, 15_000);
