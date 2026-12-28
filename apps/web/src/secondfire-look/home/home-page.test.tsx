// @vitest-environment jsdom
import { chatThreadKey } from "@secondfire/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readComposerDraft } from "../../lib/composer/composer-draft";
import { rememberLastChat } from "../../lib/spaces/last-chat";
import {
  at,
  bot,
  card,
  endWindow,
  openApp,
  part,
  press,
  routine,
  run,
  SPACE,
  shown,
  shows,
  standInServer,
  startWindow,
  text,
  USER,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);

const quotes = bot("quotes", "Quotes");
const agenda = bot("agenda", "Agenda");
const site = bot("site", "Site");
const post = bot("post", "Post");
const company = [quotes, agenda, site, post];

it("shows who waits, who works and what is done, and opens no chat to know it", async () => {
  const server = standInServer({
    bots: company,
    cards: [card(quotes, "Send quote 14 to Mountain Inn")],
    active: [run(agenda, "running", "Moves the Thursday visit")],
    recent: [run(site, "completed", "New prices on the oak page", at(13, 50))],
    routines: { post: [routine("sort", "Sorts the afternoon mail", at(17))] },
  });
  // Without Home, the app opens in the chat left last.
  rememberLastChat(SPACE, { botId: site.id });
  await openApp("/app");
  await shows(
    "Good afternoon, Mary.",
    "1 waits for you",
    "1 at work",
    "Send quote 14 to Mountain Inn",
    "Moves the Thursday visit",
    "New prices on the oak page",
    "Sorts the afternoon mail",
  );
  // A chat is marked as read only when it opens, and no bot costs a request of its own.
  expect(server.requests.filter((path) => /^(bootstrap|threads|bots|groups)\b/.test(path))).toEqual(
    [],
  );
  expect(server.requests.filter((path) => path.startsWith("routines/"))).toHaveLength(1);
}, 15_000);

it("opens the very request the person chose", async () => {
  standInServer({
    bots: company,
    cards: [card(quotes, "Send quote 14"), card(agenda, "Move the Thursday visit")],
  });
  await openApp("/app");
  await shows("Move the Thursday visit");
  press("Move the Thursday visit");
  const chosen = await part("dashboard-item-message-agenda:0");
  expect(chosen.getAttribute("aria-current")).toBe("true");
}, 15_000);

it("reads the requests again when the server says that a job changed", async () => {
  const server = standInServer({ bots: company });
  await openApp("/app");
  await shows("Nothing to confirm");
  server.answers["dashboard/list"] = () => ({
    items: [card(quotes, "Send quote 14")],
    pendingCount: 1,
    bots: [],
  });
  server.signal({ type: "runs" });
  await shows("Send quote 14", "1 waits for you");
}, 15_000);

it("still tells the person what happens in a chat, and a click opens it", async () => {
  const alerts: { title: string; onclick?: () => void }[] = [];
  vi.stubGlobal(
    "Notification",
    class {
      static permission = "granted";
      onclick?: () => void;
      constructor(readonly title: string) {
        alerts.push(this);
      }
      close() {}
    },
  );
  vi.spyOn(window, "focus").mockImplementation(() => {});
  const server = standInServer({ bots: company });
  const address = await openApp("/app");
  await shows("Nothing to confirm");
  server.signal({
    type: "alert",
    alert: {
      kind: "completion",
      title: "Quotes has finished",
      body: "Quote 14 is ready",
      spaceId: SPACE,
      botId: quotes.id,
      threadId: quotes.threadId,
    },
  });
  await vi.waitFor(() => expect(alerts.map(({ title }) => title)).toEqual(["Quotes has finished"]));
  alerts[0]?.onclick?.();
  await vi.waitFor(() => expect(address()).toBe("/app/quotes"));
}, 15_000);

it("says what could not be read, and never shows a zero for it", async () => {
  let down = true;
  const server = standInServer({ bots: company });
  server.answers["dashboard/list"] = () => {
    if (down) throw new Error("down");
    return { items: [], pendingCount: 0, bots: [] };
  };
  await openApp("/app");
  await shows("Not up to date");
  expect(text()).not.toMatch(/Nothing waits|Nothing to confirm|0 wait/);
  down = false;
  press("Retry");
  await shows("Nothing to confirm");
}, 15_000);

it("has no other way to the requests where the install has no page for them", async () => {
  const server = standInServer({
    bots: company,
    labsAvailable: [],
    cards: [card(quotes, "Send quote 14")],
    active: [run(agenda, "running", "Moves the Thursday visit")],
  });
  await openApp("/app");
  await shows("Moves the Thursday visit");
  expect(text()).not.toMatch(/Needs you|waits? for you|Nothing to confirm/);
  expect(document.querySelector('a[href*="dashboard"]')).toBeNull();
  expect(server.requests).not.toContain("dashboard/list");
}, 15_000);

it("drops the requests when the install turns their page off with the app open", async () => {
  const server = standInServer({ bots: company, cards: [card(quotes, "Send quote 14")] });
  const address = await openApp("/app");
  await shows("1 waits for you");
  const { me } = server.answers;
  server.answers.me = (input) => ({ ...Object(me?.(input)), labsAvailable: [] });
  // Every page reads the account again.
  press("Files");
  await vi.waitFor(() => expect(address()).toBe("/app/artifacts"));
  await vi.waitFor(() => expect(text()).not.toContain("Needs you"));
  press("Home");
  await part("look-home");
  await vi.waitFor(() => expect(text()).not.toMatch(/Needs you|waits? for you/));
}, 15_000);

it("turns what is written to the only bot into the chat's draft, and sends nothing", async () => {
  const server = standInServer({
    bots: [quotes],
    recent: [run(quotes, "completed", "Quote 13 for the school", at(11))],
  });
  const address = await openApp("/app");
  const place = await vi.waitFor(() => {
    const element = document.querySelector('textarea[aria-label="Write to Quotes"]');
    if (!element) throw new Error("There is no place to write to the bot");
    return element;
  });
  expect(text()).toContain("Quote 13 for the school");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
    place,
    "Ask for the oak prices",
  );
  place.dispatchEvent(new Event("input", { bubbles: true }));
  place.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await vi.waitFor(() => expect(address()).toBe("/app/quotes"));
  expect(readComposerDraft(chatThreadKey("bot:quotes", quotes.threadId))).toBe(
    "Ask for the oak prices",
  );
  expect(server.requests).not.toContain("threads/send");
}, 15_000);

it("gives two bots a card each, with what each one asks and does", async () => {
  standInServer({
    bots: [quotes, agenda],
    cards: [card(quotes, "Send quote 14")],
    active: [run(agenda, "running", "Moves the Thursday visit")],
  });
  await openApp("/app");
  await shows("Quotes waits for your yes.");
  const cards = [...document.querySelectorAll('[data-testid="look-bot"]')];
  expect(cards.map((element) => element.getAttribute("aria-label"))).toEqual(["Quotes", "Agenda"]);
  expect(cards[0]?.textContent).toContain("Send quote 14");
  expect(cards[1]?.textContent).toContain("Moves the Thursday visit");
}, 15_000);

it("starts a new account from its first job, and keeps its first steps hidden once dismissed", async () => {
  standInServer({ bots: [quotes], firstDay: true });
  await openApp("/app");
  await shows("Here is Quotes.", "The first job, in your own words", "0 of 4");
  press("Do not show the first steps again");
  await vi.waitFor(() => expect(text()).not.toContain("0 of 4"));
  await openApp("/app");
  await shows("Here is Quotes.");
  expect(text()).not.toContain("0 of 4");
}, 15_000);

it("says that a Space without bots has none, and sends a newcomer to the chats", async () => {
  standInServer({ bots: [] });
  await openApp("/app");
  await shows("No bots yet", "New bot");
  standInServer({ bots: [], newcomer: true });
  const address = await openApp("/app");
  await vi.waitFor(() => expect(address()).not.toBe("/app"));
  expect(shown("look-home")).toBeNull();
}, 15_000);

it("lists the jobs that failed today, with the reason and a retry only where the chat has one", async () => {
  const server = standInServer({
    bots: company,
    recent: [
      run(site, "failed", "New prices on the oak page", at(13, 50)),
      run(post, "failed", "Sorts the morning mail", at(9, 5)),
    ],
  });
  const ended = { status: "failed", trigger: "user", userId: USER, error: "429 Too many requests" };
  server.answers["threads/get"] = ({ botId }) => ({
    run: { ...ended, id: `run-${botId}`, retryable: botId === "site" },
  });
  server.answers["threads/retry"] = ({ runId }) => ({ runId });
  await openApp("/app");
  await shows("2 jobs did not succeed today");
  expect(server.requests).not.toContain("threads/get");
  // Along the day, the one that ended too close to now to show its name says it on hover.
  await vi.waitFor(() =>
    expect(document.querySelector('[data-kind="failed"][title]')?.getAttribute("title")).toContain(
      "New prices on the oak page, did not succeed",
    ),
  );
  press("2 jobs did not succeed today");
  const list = await part("home-list-failed");
  await vi.waitFor(() =>
    expect(
      [...list.querySelectorAll("li")].map((row) => /Retry$/.test(row.textContent ?? "")),
    ).toEqual([true, false]),
  );
  expect(list.textContent).toContain("Your model provider is rate limiting requests.");
  press("Retry");
  await vi.waitFor(() => expect(server.requests).toContain("threads/retry"));
}, 15_000);
