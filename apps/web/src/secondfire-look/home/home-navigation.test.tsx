// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { rememberLastChat } from "../../lib/spaces/last-chat";
import {
  at,
  bot,
  card,
  endWindow,
  OTHER_SPACE,
  openApp,
  part,
  press,
  routine,
  run,
  SPACE,
  SPACE_KEY,
  shown,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

afterEach(endWindow);

const quotes = bot("quotes", "Quotes");
const agenda = bot("agenda", "Agenda");
const site = bot("site", "Site");
const bots = [quotes, agenda, site];
const cards = [card(quotes, "Send quote 14"), card(agenda, "Move the Thursday visit")];

it.each([null, SPACE])(
  "keeps the card, its context and the answer in this window's Space (%s)",
  async (selected) => {
    startWindow();
    if (selected) localStorage.setItem(SPACE_KEY, selected);
    const server = standInServer({ bots, cards, otherSpace: "Shop" });
    server.answers["threads/messages"] = () => ({
      messages: [],
      olderCursor: null,
      newerCursor: null,
    });
    const replies: unknown[] = [];
    server.answers["threads/answer"] = (input) => {
      replies.push(input);
      return null;
    };
    await openApp("/app");
    await shows("Move the Thursday visit");
    // Only selection in this window dispatches the selection event.
    localStorage.setItem(SPACE_KEY, OTHER_SPACE);
    window.dispatchEvent(new Event("focus"));
    const start = server.calls.length;
    press("Move the Thursday visit");
    await part("dashboard-page");
    await vi.waitFor(() =>
      expect(server.calls.slice(start)).toContainEqual({ path: "dashboard/list", space: SPACE }),
    );
    expect(shown("look-space-menu")?.textContent).toContain("Office");
    expect(localStorage.getItem(SPACE_KEY)).toBe(OTHER_SPACE);
    const active = await part("dashboard-active-card");
    expect(active.textContent).toContain("Move the Thursday visit");
    const deny = [...active.querySelectorAll("button")].find((button) =>
      button.textContent?.endsWith("No"),
    );
    expect(deny).toBeDefined();
    deny!.click();
    await vi.waitFor(() =>
      expect(replies).toEqual([
        expect.objectContaining({ messageId: "message-agenda", botId: "agenda" }),
      ]),
    );
    for (const path of ["dashboard/list", "threads/messages", "threads/answer"]) {
      const spaces = server.calls
        .slice(start)
        .filter((call) => call.path === path)
        .map((call) => call.space);
      expect(new Set(spaces)).toEqual(new Set([SPACE]));
    }
  },
  15_000,
);

it("does not substitute a different card when a linked request has disappeared", async () => {
  startWindow();
  const server = standInServer({ bots, cards });
  await openApp("/app/dashboard?card=expired");
  const row = await part("dashboard-item-message-agenda:0");
  expect(shown("dashboard-active-card")).toBeNull();
  expect(server.requests).not.toContain("threads/messages");
  await shows("This request is no longer available");
  row.click();
  await part("dashboard-active-card");
  expect(row.getAttribute("aria-current")).toBe("true");
  expect(text()).not.toContain("This request is no longer available");
}, 15_000);

it("never substitutes a card on a live refresh of an explicit link", async () => {
  startWindow();
  const server = standInServer({ bots, cards });
  await openApp("/app/dashboard?card=message-agenda%3A0");
  await part("dashboard-active-card");
  server.answers["dashboard/list"] = () => ({
    items: cards.slice(0, 1),
    pendingCount: 1,
    bots: [],
    home: { takeovers: [] },
  });
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(shown("dashboard-item-message-agenda:0")).toBeNull());
  expect(shown("dashboard-active-card")).toBeNull();
  await shows("This request is no longer available");
}, 15_000);

it("drops a cached decision if the server withdraws permission after it opens", async () => {
  startWindow();
  const server = standInServer({ bots, cards });
  await openApp("/app/dashboard?card=message-agenda%3A0");
  await part("dashboard-active-card");
  server.answers["dashboard/list"] = () => {
    throw new Error("forbidden");
  };
  server.signal({ type: "roster" });
  await shows("Could not load cards right now.");
  expect(shown("dashboard-active-card")).toBeNull();
  expect(server.requests).not.toContain("threads/answer");
}, 15_000);

it("opens a linked card from a later page without selecting a neighbor", async () => {
  startWindow();
  localStorage.setItem(SPACE_KEY, SPACE);
  const server = standInServer({ bots, cards });
  const next = { threadId: "thread-quotes", seq: 1, createdAt: at(12) };
  server.answers["dashboard/list"] = ({ home }) => {
    const continued = home && typeof home === "object" && "before" in home;
    return {
      items: continued ? cards.slice(1) : cards.slice(0, 1),
      pendingCount: 1,
      bots: [],
      home: { takeovers: [], ...(!continued && { next }) },
    };
  };
  await openApp("/app/dashboard?card=message-agenda%3A0");
  const active = await part("dashboard-active-card");
  expect(active.textContent).toContain("Move the Thursday visit");
  expect(server.requests).not.toContain("threads/markRead");
}, 15_000);

it.each(["new", "current"] as const)(
  "reads files only for the pending card selected in the new look (%s)",
  async (look) => {
    startWindow(look);
    const proposal = card(quotes, "Send the plan", {
      block: {
        kind: "ask",
        status: "pending",
        text: "Send the plan",
        detailFormat: "text",
        detail: "Plan",
        approvalEffectId: "mail-effect",
        actions: [{ id: "allow", label: "Send" }],
      },
    });
    const server = standInServer({
      bots,
      cards: [proposal, cards[1]!],
      account: { labs: ["dashboard"] },
    });
    server.answers["dashboard/homeMail"] = () => ({
      to: "client@example.test",
      cc: "",
      bcc: "",
      subject: "Plan",
      body: "Plan",
      reply: false,
      html: false,
      attachments: [{ name: "quote-14.pdf", mimeType: "application/pdf", pages: 2 }],
    });
    await openApp("/app/dashboard?card=message-quotes%3A0");
    await part("dashboard-active-card");
    if (look === "new") {
      await shows("quote-14.pdf");
      expect(server.requests.filter((path) => path === "dashboard/homeMail")).toHaveLength(1);
      const selected = await part("dashboard-item-message-quotes:0");
      await vi.waitFor(() => expect(selected.querySelector(".look-app")).toBeTruthy());
      (await part("dashboard-item-message-agenda:0")).click();
      await vi.waitFor(() => expect(text()).not.toContain("quote-14.pdf"));
    } else {
      expect(server.requests).not.toContain("dashboard/homeMail");
      expect(text()).not.toContain("quote-14.pdf");
    }
    expect(server.requests).not.toContain("threads/answer");
  },
  15000,
);

it("ignores Home links in the original dashboard and still selects the first card", async () => {
  startWindow("current");
  standInServer({ bots, cards, account: { labs: ["dashboard"] } });
  await openApp("/app/dashboard?card=message-agenda%3A0");
  expect((await part("dashboard-item-message-quotes:0")).getAttribute("aria-current")).toBe("true");
}, 15_000);

it.each([null, SPACE])(
  "asks before leaving a minimized call in the current Space (%s)",
  async (selected) => {
    startWindow();
    if (selected) localStorage.setItem(SPACE_KEY, selected);
    const server = standInServer({ bots, cards, otherSpace: "Shop" });
    server.answers["threads/endCall"] = () => null;
    await openApp("/app");
    await shows("Office", "Move the Thursday visit");
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
    vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue();
    const { startCall, setCallMinimized, getSnapshot } = await import(
      "../../lib/calls/call-session"
    );
    startCall({ botId: quotes.id, botName: quotes.name, spaceId: SPACE });
    setCallMinimized(true);
    await part("call-return-bar");
    if (selected) {
      press("Move the Thursday visit");
      await part("dashboard-active-card");
      expect(shown("call-return-bar")).not.toBeNull();
    }
    const switchSpace = async () => {
      (await part("look-space-menu")).click();
      await vi.waitFor(() => press("Shop"));
      await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).not.toBeNull());
    };
    await switchSpace();
    press("Cancel");
    expect(getSnapshot()?.botId).toBe(quotes.id);
    expect(server.requests).not.toContain("threads/endCall");
    expect(localStorage.getItem(SPACE_KEY)).not.toBe(OTHER_SPACE);
    await switchSpace();
    press("Hang up and switch");
    await vi.waitFor(() => expect(localStorage.getItem(SPACE_KEY)).toBe(OTHER_SPACE));
    expect(getSnapshot()).toBeNull();
    await vi.waitFor(() =>
      expect(server.calls.filter(({ path }) => path === "threads/endCall")).toEqual([
        { path: "threads/endCall", space: SPACE },
      ]),
    );
  },
  15_000,
);

it.each(["2 at work", "All jobs in progress"])(
  "opens just the active jobs from %s and reads only the chosen chat",
  async (name) => {
    startWindow();
    const server = standInServer({
      bots,
      active: [run(site, "running", "New prices"), run(agenda, "running", "Visit")],
    });
    rememberLastChat(SPACE, { botId: quotes.id });
    const address = await openApp("/app");
    await shows("2 at work");
    press(name);
    const list = await part("home-list-working");
    expect([...list.querySelectorAll("a")].map((link) => link.pathname).sort()).toEqual([
      "/app/agenda",
      "/app/site",
    ]);
    expect(server.requests).not.toContain("threads/markRead");
    expect(address()).toBe("/app");
    list.querySelector<HTMLAnchorElement>('a[href="/app/site"]')?.click();
    await vi.waitFor(() => expect(address()).toBe("/app/site"));
  },
  15_000,
);

it("links each entry of the small team's schedule to its card, job or automation", async () => {
  startWindow();
  const server = standInServer({
    bots: [quotes, agenda],
    cards: [card(quotes, "Send quote 14")],
    active: [run(agenda, "running", "Move the visit")],
    routines: { quotes: [routine("sort", "Sort new requests", at(17))] },
  });
  await openApp("/app");
  await shows("Sort new requests");
  const links = [...document.querySelectorAll<HTMLAnchorElement>(".look-side-day li a")];
  const destination = (name: string) =>
    links.find((link) => link.textContent?.includes(name))?.getAttribute("href");
  expect(destination("Send quote 14")).toBe("/app/dashboard?card=message-quotes%3A0");
  expect(destination("Move the visit")).toBe("/app/agenda");
  expect(destination("Sort new requests")).toBe("/app/quotes?routine=sort");
  expect(server.requests).not.toContain("threads/markRead");
}, 15_000);

it("makes the time and words of a covered day mark visible from the keyboard", async () => {
  startWindow();
  standInServer({
    bots,
    active: [run(site, "running", "New prices")],
    recent: [{ ...run(site, "completed", "Call back", at(8, 50)), runId: "previous" }],
  });
  await openApp("/app");
  await shows("New prices");
  const button = await vi.waitFor(() => {
    const trigger = document.querySelector<HTMLButtonElement>(".look-day button");
    expect(trigger).toBeTruthy();
    return trigger!;
  });
  button?.focus();
  expect(document.activeElement).toBe(button);
  button?.click();
  const list = await part("home-list-day");
  expect(list.textContent).toMatch(/8:50.*Call back/);
  expect(list.textContent).toContain("Site");
  expect(document.querySelector<HTMLAnchorElement>(".look-day .look-who")?.pathname).toBe(
    "/app/site",
  );
}, 15_000);
