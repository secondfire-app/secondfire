// @vitest-environment jsdom
import type { DashboardCardItem } from "@secondfire/contracts";
import { chatThreadKey } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  readComposerDraft,
  readComposerDraftBindings,
  writeComposerDraft,
} from "../../lib/composer/composer-draft";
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

it("restores an hour label as soon as the moving clock leaves room for it", async () => {
  const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1200);
  const measure = HTMLElement.prototype.getBoundingClientRect;
  let left = 120;
  const bounds = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      if (this.matches(".look-now b")) return new DOMRect(left, 0, 60, 24);
      if (this.matches(".look-hours .look-axis > span"))
        return new DOMRect(this.matches(":first-child") ? 100 : 400, 0, 30, 20);
      return measure.call(this);
    });
  try {
    standInServer({ bots: company, active: [run(agenda, "running", "Estimates", at(8))] });
    await openApp("/app");
    const ticks = () => [
      ...document.querySelectorAll<HTMLElement>(".look-hours .look-axis > span"),
    ];
    await vi.waitFor(() => expect(ticks().length).toBeGreaterThan(1), 5000);
    expect(ticks()[0]!.style.visibility).toBe("hidden");
    expect(ticks()[1]!.style.visibility).not.toBe("hidden");
    left = 134;
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(ticks()[0]!.style.visibility).not.toBe("hidden"));
  } finally {
    bounds.mockRestore();
    width.mockRestore();
  }
}, 15_000);

it("shows who waits, who works and what is done, and opens no chat to know it", async () => {
  const answered = { ...site, preview: "The oak page has its new prices." };
  const server = standInServer({
    bots: [quotes, agenda, answered, post],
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
    // What came of it, and along the day what was asked.
    "The oak page has its new prices.",
    "New prices on the oak page",
    "Sorts the afternoon mail",
  );
  // A chat is marked as read only when it opens, and no bot costs a request of its own.
  expect(server.requests.filter((path) => /^(bootstrap|threads|bots|groups)\b/.test(path))).toEqual(
    [],
  );
  expect(server.requests.filter((path) => path.startsWith("routines/"))).toHaveLength(1);
}, 15_000);

it("keeps requests first and restores the hidden timeline for this person and company", async () => {
  const personal = `secondfire.tiles.${JSON.stringify([USER, "org"])}`;
  const other = `secondfire.tiles.${JSON.stringify([USER, "other"])}`;
  localStorage.setItem(other, JSON.stringify({ show: { day: false } }));
  standInServer({
    bots: company,
    cards: [card(quotes, "Approve the quote")],
    active: [run(agenda, "running", "Moves the Thursday visit")],
    recent: [run(site, "completed", "New prices on the oak page", at(13, 50))],
  });
  await openApp("/app");
  await shows("Customize", "Approve the quote", "New prices on the oak page");
  press("Customize");
  await shows("always first");
  const controls = [...document.querySelectorAll<HTMLElement>('[role="switch"]')];
  expect(controls.some((el) => el.getAttribute("aria-label") === "Needs you")).toBe(false);
  const day = controls.find((el) => el.getAttribute("aria-label") === "The day")!;
  expect(day.getAttribute("aria-checked")).toBe("true");
  day.click();
  await vi.waitFor(() => expect(document.querySelector(".look-day")).toBeNull());
  expect(JSON.parse(localStorage.getItem(personal)!).show.day).toBe(false);
  expect(text()).toContain("Approve the quote");
  await openApp("/app");
  await shows("Customize", "Approve the quote");
  expect(document.querySelector(".look-day")).toBeNull();
  press("Customize");
  await shows("always first");
  press("Reset");
  await vi.waitFor(() => expect(document.querySelector(".look-day")).not.toBeNull());
  expect(JSON.parse(localStorage.getItem(other)!).show.day).toBe(false);
}, 15_000);

it("counts a calendar read once, follows changes and drops appointments on lost access", async () => {
  const server = standInServer({
    bots: company,
    account: { labs: ["calendar"] },
    labsAvailable: ["dashboard", "calendar"],
    recent: [run(quotes, "completed", "Prepare the estimate", at(12))],
  });
  const event = {
    id: "visit",
    source: "meeting",
    title: "Supplier visit",
    startsAt: at(15),
    endsAt: at(16),
  };
  server.answers["calendar/range"] = () => [
    event,
    { ...event, id: "duplicate", source: "routine", title: "Same automation" },
  ];
  await openApp("/app");
  await shows("Appointments", "Supplier visit", "Next in the Secondfire calendar");
  expect(document.querySelector(".look-appointment")?.getAttribute("data-kind")).toBe("planned");
  expect(text()).not.toContain("Same automation");
  expect(server.requests.filter((path) => path === "calendar/range")).toHaveLength(1);
  server.answers["calendar/range"] = () => [{ ...event, title: "Design review" }];
  server.signal({ type: "meetings" });
  await shows("Design review");
  expect(text()).not.toContain("Supplier visit");
  server.answers["calendar/range"] = () => {
    throw new Error("Access removed");
  };
  server.signal({ type: "collections" });
  await shows("Load appointments again");
  expect(text()).not.toContain("Next in the Secondfire calendar");
  expect(text()).not.toContain("Design review");
}, 15_000);

it("lists every overlapping entry and keeps appointments on the side beside a single bot", async () => {
  const server = standInServer({
    bots: [quotes],
    account: { labs: ["calendar"] },
    labsAvailable: ["dashboard", "calendar"],
    recent: [run(quotes, "completed", "Estimate ready", at(10))],
  });
  server.answers["calendar/range"] = () => [
    ...["Visit", "Interview"].map((id) => ({
      id,
      title: id,
      source: "collection",
      startsAt: at(11),
      endsAt: at(12),
    })),
    {
      id: "site",
      title: "Walkthrough",
      notes: "With the supplier",
      source: "collection",
      startsAt: at(32),
    },
    {
      id: "meeting",
      title: "Planning",
      notes: "https://meet.example.org/room",
      source: "meeting",
      startsAt: at(33),
    },
  ];
  await openApp("/app");
  await shows(
    "Visit",
    "Interview",
    "Estimate ready",
    "Walkthrough",
    "With the supplier",
    "Planning",
  );
  expect(text()).not.toContain("meet.example.org");
  expect(document.querySelector(".look-side-day ol:last-child")?.textContent).toContain(
    "Walkthrough",
  );
  const targets = document.querySelectorAll('.look-side-day a[href="/app/calendar"]');
  expect(targets.length).toBeGreaterThanOrEqual(4);
}, 15_000);

it("keeps earlier work visible and opens all computer jobs without starting a screen", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1300);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(200);
  const server = standInServer({
    bots: company,
    active: [
      { ...run(agenda, "running", "Book the visit"), home: { startedAt: at(14), computer: true } },
      { ...run(site, "running", "New prices"), home: { startedAt: at(14), computer: false } },
    ],
    recent: [
      { ...run(agenda, "completed", "Checked times", at(11)), runId: "earlier" },
      { ...run(site, "completed", "Almost touching", at(13, 55)), runId: "later" },
    ],
    routines: { post: [routine("sort", "Sorts the afternoon mail", at(17))] },
  });
  await openApp("/app");
  await shows("At the computer", "Checked times", "Almost touching");
  const drawn = [...document.querySelectorAll('.look-day [data-kind="done"] .look-name b')];
  expect(drawn.map((el) => el.textContent)).toEqual(["Checked times"]);
  const tile = document.querySelector(".look-computers");
  expect(tile?.textContent).toContain("Book the visit");
  expect(tile?.textContent).not.toContain("New prices");
  tile?.querySelector("button")?.click();
  const list = await part("home-list-computers");
  expect(list.querySelector("a")?.getAttribute("href")).toBe("/app/agenda");
  expect(list.querySelector('a[href="/app/site?computers=site"]')).not.toBeNull();
  expect(server.requests.some((path) => /^(bootstrap|threads|computer)\b/.test(path))).toBe(false);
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

it("counts the requests that do not fit, even where that takes the place of one more", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1200);
  // Under the request to read first there is room for three others, and not for a line as well.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === "LI" ? 190 : 385;
  });
  const bots = [...company, bot("phone", "Phone")];
  standInServer({ bots, cards: bots.map((from) => card(from, `${from.name} asks`)) });
  await openApp("/app");
  await shows("5 wait for you", "Quotes asks", "Agenda asks", "Site asks", "2 more");
}, 15_000);

it("reads the requests again when the server says that a job changed", async () => {
  const server = standInServer({ bots: company });
  await openApp("/app");
  await shows("Nothing to confirm");
  server.answers["dashboard/list"] = () => ({
    items: [card(quotes, "Send quote 14")],
    pendingCount: 1,
    bots: [],
    home: { takeovers: [] },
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
    return { items: [], pendingCount: 0, bots: [], home: { takeovers: [] } };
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

/** Where the page lets the person write to a bot. */
const writingPlace = () =>
  vi.waitFor(() => {
    const place = document.querySelector<HTMLTextAreaElement>("main textarea");
    if (!place) throw new Error("There is no place to write to the bot");
    return place;
  });

function write(place: HTMLTextAreaElement, words: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(place, words);
  place.dispatchEvent(new Event("input", { bubbles: true }));
}

const quotesChat = chatThreadKey("bot:quotes", quotes.threadId);

it("keeps what is written to the only bot in the chat's draft, and sends nothing", async () => {
  const server = standInServer({
    bots: [{ ...quotes, preview: "Quote 13 is ready." }],
    recent: [run(quotes, "completed", "Quote 13 for the school", at(11))],
  });
  const address = await openApp("/app");
  const place = await writingPlace();
  expect(text()).toContain("Quote 13 is ready.");
  write(place, "Ask for the oak prices");
  // Whatever the person opens next, the words are safe without a button to keep them.
  press("Files");
  await vi.waitFor(() => expect(address()).toBe("/app/artifacts"));
  press("Home");
  const again = await writingPlace();
  expect(again.value).toBe("Ask for the oak prices");
  again.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await vi.waitFor(() => expect(address()).toBe("/app/quotes"));
  expect(readComposerDraft(quotesChat)).toBe("Ask for the oak prices");
  expect(server.requests).not.toContain("threads/send");
}, 15_000);

it("goes on with what was left in the chat's box, until the chat sends it", async () => {
  standInServer({
    bots: [quotes],
    recent: [run(quotes, "completed", "Quote 13 for the school", at(11))],
  });
  const agendaBot = { kind: "bot", id: agenda.id, name: agenda.name } as const;
  const named = [{ start: 4, end: 11, mention: agendaBot }];
  writeComposerDraft(quotesChat, "Ask @Agenda for a day", undefined, named);
  await openApp("/app");
  const place = await writingPlace();
  expect(place.value).toBe("Ask @Agenda for a day");
  const longer = "Please ask @Agenda for a day";
  write(place, longer);
  // The chat still knows which bot was named.
  expect(readComposerDraftBindings(quotesChat)).toEqual([
    { start: 11, end: 18, mention: agendaBot },
  ]);
  // What reaches the draft from the chat just left: dictated words, then the answer to a send.
  const drafts = await import("../../lib/composer/composer-draft");
  drafts.appendComposerDraftText(quotesChat, "this week");
  await vi.waitFor(() => expect(place.value).toBe(`${longer} this week`));
  const sent = drafts.beginComposerDraftSubmission(quotesChat, `${longer} this week`);
  drafts.settleComposerDraftSubmission(quotesChat, sent, true);
  await vi.waitFor(() => expect(place.value).toBe(""));
}, 15_000);

it("without a network lets the whole request be read, and says that it cannot be decided", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  // A page with the room to show the email whole.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
  const email = {
    kind: "ask",
    text: "Send quote 14 to Mountain Inn",
    detail: "Quote 14\n\nHere are the four shutters.",
    emailEnvelope: { to: ["inn@example.com"], cc: [] },
  } as DashboardCardItem["block"];
  standInServer({ bots: [quotes], cards: [card(quotes, "Send quote 14", { block: email })] });
  await openApp("/app");
  await shows("Here are the four shutters.", "Without a network you can read, not decide");
  expect(text()).not.toContain("Read and decide");
}, 15_000);

it("gives two bots a card each, with what each one asks and does", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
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
  expect(cards[1]?.querySelector<HTMLButtonElement>(".look-work button")?.disabled).toBe(true);
  expect(cards.map((tile) => tile.querySelector<HTMLAnchorElement>("h2 a")?.pathname)).toEqual([
    "/app/quotes",
    "/app/agenda",
  ]);
}, 15_000);

it("stops the displayed run without asking to stop the whole chat", async () => {
  const job = run(agenda, "running", "Moves the Thursday visit");
  const server = standInServer({ bots: [agenda], active: [job] });
  const calls: unknown[] = [];
  server.answers["threads/stopRun"] = (input) => {
    calls.push(input);
    return { ok: true };
  };
  await openApp("/app");
  await shows("Moves the Thursday visit");
  press("Stop");
  await vi.waitFor(() =>
    expect(calls).toEqual([{ runId: job.runId, botId: agenda.id, stopId: expect.any(String) }]),
  );
  expect(server.requests).not.toContain("threads/stop");
}, 15_000);

it("offers the second job as an editable name without creating a bot on the spot", async () => {
  const server = standInServer({ bots: [quotes], cards: [card(quotes, "Review quote 14")] });
  await openApp("/app");
  await shows("Another trade?", "Records invoices");
  press("Accounting");
  const dialog = await part("create-bot-dialog");
  expect(dialog.querySelector("input")?.value).toBe("Accounting");
  expect(server.requests).not.toContain("bots/create");
  press("Cancel");
  await vi.waitFor(() => expect(shown("create-bot-dialog")).toBeNull());
  press("Hide these suggestions");
  await vi.waitFor(() => expect(text()).not.toContain("Another trade?"));
  await openApp("/app");
  await shows("Review quote 14");
  expect(text()).not.toContain("Another trade?");
}, 15_000);

it("starts a new account from its first job, and keeps its first steps hidden once dismissed", async () => {
  const server = standInServer({
    bots: [quotes],
    firstDay: true,
    billing: { funding: "credits", balanceUsd: 3 },
  });
  await openApp("/app");
  await shows("Here is Quotes.", "Your first task is ready", "0 of 4", "300 credits");
  const place = await writingPlace();
  expect(place.value).toContain("prepare a quote");
  expect(readComposerDraft(quotesChat)).toBe("");
  expect(server.requests).not.toContain("mail/mailboxes");
  expect(server.requests).not.toContain("meetingCalendar/status");
  write(place, "");
  await vi.waitFor(() => expect(place.value).toBe(""));
  await shows("The first job, in your own words");
  press("Do not show the first steps again");
  await vi.waitFor(() => expect(text()).not.toContain("0 of 4"));
  await openApp("/app");
  await shows("Here is Quotes.");
  expect((await writingPlace()).value).toBe("");
  expect(text()).not.toContain("0 of 4");
  server.answers["runs/list"] = ({ filter }) => ({
    runs: filter === "active" ? [run(quotes, "running", "A quote for four shutters")] : [],
  });
  await openApp("/app");
  await shows("Quotes is at work.", "A quote for four shutters");
}, 15_000);

it("takes the displayed suggestion to chat only on request, preserving an earlier draft", async () => {
  const server = standInServer({ bots: [quotes], firstDay: true });
  const address = await openApp("/app");
  await shows("Send to Quotes");
  const proposal = (await writingPlace()).value;
  expect(proposal.length).toBeGreaterThan(0);
  expect(readComposerDraft(quotesChat)).toBe("");
  press("Send to Quotes");
  await vi.waitFor(() => expect(address()).toBe("/app/quotes"));
  expect(readComposerDraft(quotesChat)).toBe(proposal);
  expect(server.requests.filter((path) => /send|answer/i.test(path))).toEqual([]);
  writeComposerDraft(quotesChat, "The frames we measured");
  await openApp("/app");
  await shows("Send to Quotes");
  expect((await writingPlace()).value).toBe("The frames we measured");
}, 15_000);

it("uses the first bot's own mailbox and follows calendar changes without reading any events", async () => {
  const server = standInServer({
    bots: [quotes],
    firstDay: true,
    labsAvailable: ["dashboard", "mail", "calendar"],
    account: { labs: ["mail", "calendar"] },
  });
  server.answers["mail/mailboxes"] = () => [
    { botId: "other", address: "another@example.com" },
    { botId: quotes.id, address: "quotes@example.com" },
  ];
  let connected = false;
  server.answers["meetingCalendar/status"] = ({ botId, includeConnection }) => ({
    available: botId === quotes.id && !!includeConnection,
    connected,
  });
  await openApp("/app");
  await shows(
    "Mail connected",
    "quotes@example.com",
    "Connect your calendar",
    "Write a message",
    "1 of 5",
  );
  expect(text()).not.toContain("another@example.com");
  connected = true;
  server.signal({ type: "meetingCalendar" });
  await shows("Calendar connected", "2 of 5", "Meetings");
  expect(server.requests).not.toContain("meetingCalendar/upcoming");
}, 15_000);

const question = card(quotes, "Which job do I start with?", {
  trigger: "created",
  block: {
    kind: "ask",
    text: "Which job do I start with?",
    actions: [
      { id: "a", label: "A quote for four shutters" },
      { id: "b", label: "The prices in the list" },
    ],
  } as DashboardCardItem["block"],
});

it("waits to know whether the only bot is new, and never shows it first as one that is not", async () => {
  const server = standInServer({
    bots: [quotes],
    cards: [question],
    firstDay: true,
    doneSteps: ["connect_app"],
  });
  const jobs = deferred<{ runs: [] }>();
  server.answers["runs/list"] = () => jobs.promise;
  const pages: string[] = [];
  const watch = new MutationObserver(() =>
    pages.push(document.querySelector("main")?.textContent ?? ""),
  );
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  await openApp("/app");
  const { queryClient } = await import("../../lib/query/query");
  const wasRead = (name: string) =>
    queryClient
      .getQueryCache()
      .getAll()
      .some(({ queryKey, state }) => state.data && JSON.stringify(queryKey).includes(name));
  await vi.waitFor(() => expect(["dashboard", "checklist"].every(wasRead)).toBe(true));
  jobs.resolve({ runs: [] });
  await shows("Here is Quotes.", "1 of 4");
  watch.disconnect();
  // A greeting is no request, one bot is enough to begin, and the steps show those done too.
  expect(pages.filter((page) => /waits for you|Read and decide|New bot/.test(page))).toEqual([]);
  const steps = pages.filter((page) => page.includes("1 of 4"));
  expect(steps.filter((page) => !page.includes("Connect an app"))).toEqual([]);
}, 15_000);

it("puts what a new bot asks over the box, and its ideas in the box for the person to change", async () => {
  const server = standInServer({ bots: [quotes], cards: [question] });
  const address = await openApp("/app");
  await shows("Here is Quotes.", "Waits for you");
  const place = await writingPlace();
  expect(place.labels?.[0]?.textContent).toBe("Which job do I start with?");
  expect(place.value).toBe("");
  press("The prices in the list");
  await vi.waitFor(() => expect(place.value).toBe("The prices in the list"));
  // Another idea takes the place of the first, but never of the person's own words.
  press("A quote for four shutters");
  await vi.waitFor(() => expect(place.value).toBe("A quote for four shutters"));
  write(place, "For Mrs Reed");
  press("A quote for four shutters");
  const wanted = "For Mrs Reed\nA quote for four shutters";
  await vi.waitFor(() => expect(place.value).toBe(wanted));
  press("Send to Quotes");
  await vi.waitFor(() => expect(address()).toBe("/app/quotes"));
  expect(readComposerDraft(quotesChat)).toBe(wanted);
  expect(server.requests.filter((path) => /send|answer/i.test(path))).toEqual([]);
}, 15_000);

it("shows what the only bot asks without waiting for its jobs", async () => {
  const server = standInServer({ bots: [quotes], cards: [card(quotes, "Send quote 14")] });
  server.answers["runs/list"] = () => new Promise(() => {});
  await openApp("/app");
  await shows("Quotes waits for your yes.", "What Quotes does", "Waits for you", "Send quote 14");
}, 15_000);

it("counts a bot stopped at a screen only for the person it asked", async () => {
  const atScreen = { threadStatus: "waiting_takeover" } as const;
  const server = standInServer({
    bots: [
      bot("quotes", "Quotes", { ...atScreen, conversationMode: "private" }),
      bot("agenda", "Agenda", atScreen),
      bot("site", "Site", atScreen),
      post,
    ],
  });
  server.answers["dashboard/list"] = () => ({
    items: [],
    pendingCount: 0,
    bots: [],
    home: {
      takeovers: [quotes, agenda].map(({ id, threadId }) => ({
        botId: id,
        threadId,
        groupId: null,
      })),
    },
  });
  await openApp("/app");
  await shows("2 wait for you");
  const rows = [...document.querySelectorAll("main li")]
    .map((row) => row.textContent ?? "")
    .filter((row) => row.includes("Needs you at its computer"));
  expect(rows).toEqual([expect.stringContaining("Quotes"), expect.stringContaining("Agenda")]);
  expect(server.requests).not.toContain("threads/get");
}, 15_000);

it("does not say that a bot waits for this person when it may wait for a colleague", async () => {
  standInServer({ bots: [bot("quotes", "Quotes", { threadStatus: "waiting_input" })] });
  await openApp("/app");
  await shows("Waits for an answer");
  expect(text()).not.toMatch(/waits for you/i);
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

it("follows another window's draft changes and catches missed changes on focus", async () => {
  standInServer({ bots: [quotes], recent: [run(quotes, "completed", "Quote 13")] });
  await openApp("/app");
  const place = await writingPlace();
  const { composerDraftStorageKey } = await import("../../lib/composer/composer-draft");
  const key = composerDraftStorageKey(quotesChat);
  localStorage.setItem(key, "First version");
  window.dispatchEvent(
    new StorageEvent("storage", { key, newValue: "First version", storageArea: localStorage }),
  );
  await vi.waitFor(() => expect(place.value).toBe("First version"));
  localStorage.setItem(key, "Second version");
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(place.value).toBe("Second version"));
  localStorage.removeItem(key);
  window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  await vi.waitFor(() => expect(place.value).toBe(""));
}, 15_000);

it("preserves both edits when typing before the other window's storage event", async () => {
  standInServer({ bots: [quotes], recent: [run(quotes, "completed", "Quote 13")] });
  await openApp("/app");
  const place = await writingPlace();
  write(place, "A");
  writeComposerDraft(quotesChat, "B");
  write(place, "A2");
  await vi.waitFor(() => expect(place.value).toContain("A2"));
  await openApp("/app");
  const again = await writingPlace();
  expect(again.value).toBe("A2");
  press("Review saved drafts");
  const dialog = await part("draft-copies");
  expect(dialog.textContent).toContain("B");
  press("Use this draft");
  await vi.waitFor(() => expect(again.value).toBe("B"));
  press("Review saved drafts");
  expect((await part("draft-copies")).textContent).toContain("A2");
}, 15_000);
