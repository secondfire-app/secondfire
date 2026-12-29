// @vitest-environment jsdom
import { chatThreadKey } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readComposerDraft, writeComposerDraft } from "../../lib/composer/composer-draft";
import {
  bot,
  endWindow,
  openApp,
  part,
  press,
  run,
  shown,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);

const shop = bot("shop", "Quotes");
const box = () => document.querySelector<HTMLTextAreaElement>("main textarea")!;
const setup = (doneSteps: string[] = [], name = shop.name) => {
  const server = standInServer({
    bots: [bot(shop.id, name)],
    firstDay: true,
    doneSteps,
    labsAvailable: ["dashboard", "mail", "calendar"],
    account: { labs: ["mail", "calendar"] },
  });
  server.answers["mail/mailboxes"] = () => [{ botId: shop.id, address: "shop@example.com" }];
  server.answers["meetingCalendar/status"] = () => ({ available: true, connected: true });
  return server;
};

it("keeps the first message outstanding, then closes the same checklist once it is sent", async () => {
  const completed = ["create_routine", "second_bot"];
  const server = setup(completed);
  await openApp("/app");
  await shows("Calendar connected", "Mail connected");
  const steps = await part("look-first-steps");
  expect(steps.textContent).toContain("Write a message");
  expect(steps.textContent).toContain("4 of 5");
  completed.push("first_message");
  server.answers["runs/list"] = ({ filter }) => ({
    runs: filter === "recent" ? [run(shop, "completed", "Review the draft")] : [],
  });
  await openApp("/app");
  await shows("Review the draft");
  await vi.waitFor(() => expect(shown("look-first-steps")).toBeNull());
}, 15000);

it("uses the same connected calendar after the first job and never reopens a completed app step", async () => {
  const server = setup(["first_message"]);
  server.answers["runs/list"] = ({ filter }) => ({
    runs: filter === "active" ? [run(shop, "running", "Draft a reply")] : [],
  });
  await openApp("/app");
  await shows("Draft a reply", "To get started");
  await shows("Calendar connected", "3 of 5");
  setup(["connect_app"]).answers["meetingCalendar/status"] = () => ({
    available: true,
    connected: false,
  });
  await openApp("/app");
  await shows("To get started", "Mail connected");
  expect(text()).not.toContain("Connect your calendar");
  expect(text()).toContain("2 of 5");
}, 15000);

it("reserves the rows until both sources resolve and keeps the last result on a read error", async () => {
  const server = setup();
  const calendar = deferred<{ available: boolean; connected: boolean }>();
  server.answers["meetingCalendar/status"] = () => calendar.promise;
  await openApp("/app");
  const steps = await part("look-first-steps");
  expect(steps.getAttribute("aria-busy")).toBe("true");
  expect(steps.textContent).not.toContain("Connect an app");
  expect(steps.textContent).not.toContain("of 4");
  calendar.resolve({ available: true, connected: true });
  await shows("Calendar connected", "2 of 5");
  const refuse = () => {
    throw new Error("Offline");
  };
  server.answers["meetingCalendar/status"] = refuse;
  server.answers["mail/mailboxes"] = refuse;
  server.signal({ type: "mail" });
  server.signal({ type: "meetingCalendar" });
  const { queryClient } = await import("../../lib/query/query");
  await vi.waitFor(() =>
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .filter((q) => q.state.status === "error" && q.state.data !== undefined),
    ).toHaveLength(2),
  );
  expect(steps.textContent).toContain("Calendar connected");
  expect(steps.textContent).toContain("shop@example.com");
  expect(steps.textContent).toContain("2 of 5");
}, 15000);

it("does not mistake a mailbox name left after domain removal for a working address", async () => {
  const server = setup();
  server.answers["mail/mailboxes"] = () => [{ botId: shop.id, address: "shop" }];
  await openApp("/app");
  await shows("Calendar connected");
  expect(text()).not.toContain("Mail connected");
  expect(text()).toContain("1 of 4");
}, 15000);

it.each([
  ["Mail", "Which emails from today"],
  ["Agenda", "Find a free hour"],
  ["Accounting", "Which invoices are due"],
])(
  "offers a self-contained first job for %s without a connected source",
  async (name, unavailable) => {
    const server = standInServer({ bots: [bot("trade", name)], firstDay: true });
    server.answers["dashboard/homeSources"] = () => ({
      mail: false,
      calendar: false,
      invoices: false,
    });
    await openApp("/app");
    await shows("Your first task is ready");
    expect(box().value).not.toContain(unavailable);
    expect(box().value).not.toBe("");
  },
  15000,
);

it("uses a connected mail app even when there is no built-in mailbox", async () => {
  const server = standInServer({ bots: [bot("mail", "Mail")], firstDay: true });
  server.answers["dashboard/homeSources"] = () => ({
    mail: true,
    calendar: false,
    invoices: false,
  });
  await openApp("/app");
  await shows("Your first task is ready");
  expect(box().value).toContain("Which emails from today");
}, 15000);

it("hands off a file without accepting the untouched example", async () => {
  const server = standInServer({ bots: [shop], firstDay: true });
  const address = await openApp("/app");
  await shows("Send to Quotes");
  const input = document.querySelector<HTMLInputElement>("main input[type=file]")!;
  Object.defineProperty(input, "files", {
    value: [new File(["dimensions"], "sample.txt", { type: "text/plain" })],
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await vi.waitFor(() => expect(address()).toBe("/app/shop"));
  expect(readComposerDraft(chatThreadKey("bot:shop", shop.threadId))).toBe("");
  expect(server.requests.some((path) => path.endsWith("/send"))).toBe(false);
}, 15000);

it("sets the example aside for dictation and restores it on cancel", async () => {
  const server = standInServer({
    bots: [shop],
    firstDay: true,
    account: { phoneCallsEnabled: true },
  });
  server.answers["threads/get"] = () => new Promise(() => {});
  await openApp("/app");
  await shows("Send to Quotes");
  const proposal = box().value;
  press("Dictate");
  await shows("Listening");
  expect(box().value).toBe("");
  press("Cancel dictation");
  await vi.waitFor(() => expect(box().value).toBe(proposal));
  expect(readComposerDraft(chatThreadKey("bot:shop", shop.threadId))).toBe("");
}, 15000);

it("uses the bot's calendar grant for suggestions, independently of meeting invitations", async () => {
  const server = setup([], "Agenda");
  let calendar = false;
  server.answers["dashboard/homeSources"] = () => ({ mail: false, calendar, invoices: false });
  await openApp("/app");
  await shows("Calendar connected", "Your first task is ready");
  expect(box().value).toContain("Help me plan my week");
  calendar = true;
  server.answers["meetingCalendar/status"] = () => ({ available: true, connected: false });
  await openApp("/app");
  await shows("Connect your calendar", "Your first task is ready");
  expect(box().value).toContain("Find a free hour");
}, 15_000);

it.each([
  ["Mail", "app", "Which emails from today"],
  ["Mail", "mailbox", "Help me write an email"],
  ["Accounting", "mailbox", "Help me sort my invoices"],
  ["Accounting", "app", "Look in my emails for invoices"],
])(
  "offers a task for %s based only on app access with a connected %s, even after dismissal",
  async (name, source, expected) => {
    const server = setup([], name);
    server.answers["dashboard/homeSources"] = () => ({
      mail: source === "app",
      calendar: false,
      invoices: false,
    });
    if (source === "app") server.answers["mail/mailboxes"] = () => [];
    await openApp("/app");
    await shows("Calendar connected", "Your first task is ready");
    const task = box().value;
    expect(task).toContain(expected);
    if (source === "mailbox") expect(text()).toContain("Mail connected");
    press("Do not show the first steps again");
    await vi.waitFor(() => expect(shown("look-first-steps")).toBeNull());
    expect(box().value).toBe(task);
    await openApp("/app");
    await shows("Your first task is ready");
    expect(box().value).toBe(task);
    expect(shown("look-first-steps")).toBeNull();
  },
  15_000,
);

it("neither shows nor counts a finished checklist while confirming the last connection", async () => {
  const server = setup(["first_message", "create_routine", "second_bot"]);
  const calendar = deferred<{ available: boolean; connected: boolean }>();
  let views = 0;
  server.answers["meetingCalendar/status"] = () => calendar.promise;
  server.answers["analytics/onboardingChecklist"] = ({ action }) => {
    if (action === "viewed") views++;
    return {};
  };
  await openApp("/app");
  await vi.waitFor(() => expect(server.requests).toContain("meetingCalendar/status"));
  const waiting = shown("look-first-steps");
  calendar.resolve({ available: true, connected: true });
  await shows("Your first task is ready");
  expect(waiting).toBeNull();
  expect(shown("look-first-steps")).toBeNull();
  expect(views).toBe(0);
  server.answers["meetingCalendar/status"] = () => ({ available: true, connected: false });
  await openApp("/app");
  await shows("Connect your calendar", "4 of 5");
  await vi.waitFor(() => expect(views).toBe(1));
}, 15_000);

it("keeps the box empty after the first suggestion is taken to chat and cleared there", async () => {
  const server = standInServer({ bots: [shop], firstDay: true });
  const thread = chatThreadKey("bot:shop", shop.threadId);
  const address = await openApp("/app");
  await shows("Send to Quotes");
  const task = box().value;
  press("Send to Quotes");
  await vi.waitFor(() => expect(address()).toBe("/app/shop"));
  expect(readComposerDraft(thread)).toBe(task);
  writeComposerDraft(thread, "");
  await openApp("/app");
  await shows("To get started", "What do you need for a quote?");
  expect(box().value).toBe("");
  expect(server.requests.some((path) => /send|answer/i.test(path))).toBe(false);
}, 15_000);

it("keeps only rewarded tasks and does not infer a mail app from the bot’s address", async () => {
  const server = setup([], "Mail");
  server.answers["onboarding/checklist"] = () => ({
    eligible: true,
    creditsEnabled: true,
    totalRewardCents: 800,
    earnedRewardCents: 0,
    steps: ["first_message", "connect_app", "create_routine", "second_bot"].map((id) => ({
      id,
      completed: false,
      rewardCents: 200,
    })),
  });
  await openApp("/app");
  await shows("Your first task is ready", "Write a message");
  expect(box().value).toContain("Help me write an email");
  expect(server.requests).not.toContain("mail/mailboxes");
  const steps = await part("look-first-steps");
  expect(steps.textContent).toContain("0 of 4");
  expect(steps.textContent).not.toContain("Mail connected");
  expect(server.requests).not.toContain("meetingCalendar/status");
}, 15_000);
