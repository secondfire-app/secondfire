// @vitest-environment jsdom
import type { DesktopActivityBridge, DesktopRecentBot, DesktopReport } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bot,
  card,
  endWindow,
  openApp,
  run,
  standInServer,
  startWindow,
  USER,
} from "../look.test-support";

const desktop = vi.hoisted(() => ({ bridge: undefined as object | undefined }));
vi.mock("../../lib/platform/desktop", async (actual) => ({
  ...(await actual<object>()),
  desktopBridge: () => desktop.bridge,
}));
// jsdom never loads an image, so no avatar would ever be drawn.
vi.mock("../../lib/platform/notification-icon.js", () => ({
  trayIcon: async () => undefined,
  prepareNotificationIcons() {},
}));

const SLOW = { timeout: 10_000 };
const quotes = bot("quotes", "Quotes", { unread: true });
/** What the Mac shows after each message: a report, or nothing. */
let shown: (DesktopReport | null)[];
/** What the page told the menu and the Dock by itself, with no round. */
let menus: string[][];
let badges: number[];
/** As the desktop app keeps it: the round given last, void while the screen is away. */
let round: number | null;
let away: boolean;
let held: boolean;
let follow: (target: string) => void;
const readers = new Set<() => void>();
const openers = new Set<(id: string) => void>();
const openBot = (id: string) => openers.forEach((open) => void open(id));
/** How many answers the server began, when the Mac app closed last, and what came too late. */
let answersBegun: number;
let closedAt: number;
let stale: string[];

const summary = () => shown.at(-1)?.activity;
const names = () => shown.at(-1)?.bots.map(({ name }) => name) ?? [];

/** Empties the Mac app: only what the server is asked from here on may show. */
function close() {
  round = null;
  closedAt = answersBegun;
  shown.push(null);
}
function lock() {
  away = true;
  close();
}
function unlock() {
  away = false;
  close();
  for (const reader of readers) reader();
}

beforeEach(() => {
  startWindow();
  shown = [];
  menus = [];
  badges = [];
  answersBegun = 0;
  closedAt = 0;
  stale = [];
  let rounds = 0;
  round = null;
  away = false;
  held = false;
  const begin = () => {
    close();
    round = ++rounds;
    return round;
  };
  desktop.bridge = {
    platform: "darwin",
    badge: { set: async (count: number) => badges.push(count) },
    tray: {
      setRecentBots: async (bots: DesktopRecentBot[]) => {
        menus.push(bots.map(({ name }) => name));
      },
      onOpenBot: (listener: (id: string) => void) => {
        openers.add(listener);
        return () => openers.delete(listener);
      },
    },
    activity: {
      begin: async () => {
        held = true;
        return begin();
      },
      leave: async () => (held ? begin() : null),
      set: async (report: DesktopReport) => {
        if (away || report.round !== round) return false;
        shown.push(report);
        for (const [name, begun] of JSON.stringify(report).matchAll(/user-\d (\d+)/g))
          if (Number(begun) <= closedAt) stale.push(name);
        if (!report.activity) held = false;
        return true;
      },
      onOpen: (listener: (target: string) => void) => {
        follow = listener;
        return () => {};
      },
      onRead: (listener: () => void) => {
        readers.add(listener);
        return () => readers.delete(listener);
      },
    },
  };
});
afterEach(() => {
  endWindow();
  readers.clear();
  openers.clear();
  desktop.bridge = undefined;
});

/** Lets everything already answered reach the page. */
const settle = () => act(async () => vi.advanceTimersByTimeAsync(50));

it("tells the Mac app what waits, and opens what it asks for without loading the page again", async () => {
  standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
  const address = await openApp("/app/artifacts");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  // The frame is what reports, so it is on the page by now.
  expect(document.querySelector(".look-bar")).not.toBeNull();
  expect(summary()?.requests).toMatchObject([
    { id: "message-quotes:0", title: "Send the quote", from: "From the Office Space" },
  ]);
  follow("request:unknown");
  expect(address()).toBe("/app/artifacts");
  follow("request:message-quotes:0");
  await vi.waitFor(() => expect(address()).toContain("card=message-quotes%3A0"));
}, 20_000);

it("cuts no character in half", async () => {
  const title = `${"A".repeat(198)}\u{1F600}B`;
  standInServer({ bots: [quotes], cards: [card(quotes, title)] });
  await openApp("/app/artifacts");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  expect(summary()?.requests[0]?.title).toBe(`${"A".repeat(198)}\u2026`);
}, 20_000);

it.each(["/app", "/app/quotes", "/app/artifacts"])(
  "tells the bots, the requests and both numbers at %s in one report, and nothing beside it",
  async (path) => {
    standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
    const address = await openApp(path);
    await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
    expect(shown.at(-1)).toMatchObject({ unread: 1, bots: [{ name: "Quotes", unread: true }] });
    expect(menus.flat()).toEqual([]);
    expect(badges.filter(Boolean)).toEqual([]);
    openBot("unknown");
    openBot("quotes");
    await vi.waitFor(() => expect(address()).toBe("/app/quotes"));
  },
  20_000,
);

const READS = ["dashboard/list", "spaces/list", "runs/list"];
type Server = ReturnType<typeof standInServer>;

/** Holds back what is asked from now until `later`: the answers the server had at that moment. */
function holdReads(server: Server) {
  const asked = new Set<string>();
  const old = deferred();
  let holding = true;
  for (const name of READS) {
    const answer = server.answers[name]!;
    server.answers[name] = async (input) => {
      const value = structuredClone(answer(input));
      if (!holding) return value;
      asked.add(name);
      await old.promise;
      return value;
    };
  }
  return {
    allAsked: () => vi.waitFor(() => expect(asked.size).toBe(READS.length), SLOW),
    later: () => {
      holding = false;
    },
    release: () => old.resolve(),
  };
}

it("reads again at the start, when what it was already reading began before its round", async () => {
  const cards = [card(quotes, "Already decided")];
  const server = standInServer({ bots: [quotes], cards });
  const early = holdReads(server);
  // The Mac comes back while the page starts: its first reads are out before it has a round.
  const bridge = (desktop.bridge as { activity: DesktopActivityBridge }).activity;
  const { begin } = bridge;
  const slow = deferred();
  bridge.begin = async () => {
    await slow.promise;
    return begin();
  };
  await openApp("/app/artifacts");
  await early.allAsked();
  early.later();
  cards.length = 0;
  slow.resolve();
  await settle();
  early.release();
  await vi.waitFor(() => expect(summary()?.waiting).toBe(0), SLOW);
  expect(shown.filter((report) => report?.activity?.waiting)).toEqual([]);
}, 20_000);

it("does not tell what a read begun before the unlock found, even when its answer comes after", async () => {
  const bots = [quotes];
  const cards = [card(quotes, "Already decided")];
  const server = standInServer({ bots, cards });
  await openApp("/app/quotes");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  const early = holdReads(server);
  server.signal({ type: "roster" });
  server.signal({ type: "runs" });
  await early.allAsked();
  early.later();
  lock();
  cards.length = 0;
  bots.splice(0, 1, bot("agenda", "Agenda"));
  const before = shown.length;
  unlock();
  await vi.waitFor(() => expect(names()).toEqual(["Agenda"]), SLOW);
  early.release();
  await settle();
  await settle();
  expect(shown.at(-1)).toMatchObject({ unread: 0, bots: [{ name: "Agenda" }] });
  expect(JSON.stringify(shown.slice(before))).not.toMatch(/Quotes|Already decided/);
  expect(menus.flat()).toEqual([]);
}, 20_000);

it("stays empty while the read after the unlock fails, without asking over and over", async () => {
  const server = standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
  await openApp("/app/artifacts");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  const answer = server.answers["runs/list"]!;
  server.answers["runs/list"] = () => Promise.reject(new Error("offline"));
  unlock();
  await settle();
  await settle();
  expect(shown.at(-1)).toBeNull();
  const asked = server.requests.length;
  await act(async () => vi.advanceTimersByTimeAsync(5_000));
  expect(server.requests.length).toBe(asked);
  expect(shown.at(-1)).toBeNull();
  server.answers["runs/list"] = answer;
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
}, 20_000);

it("does not count a read already under way when another one fails", async () => {
  const cards = [card(quotes, "Already decided")];
  const server = standInServer({ bots: [quotes], cards });
  await openApp("/app/artifacts");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  const answer = server.answers["spaces/list"]!;
  const early = holdReads(server);
  server.answers["spaces/list"] = () => Promise.reject(new Error("offline"));
  server.signal({ type: "runs" });
  await settle();
  early.later();
  cards.length = 0;
  const before = shown.length;
  server.signal({ type: "roster" });
  await vi.waitFor(() => expect(shown.length).toBeGreaterThan(before), SLOW);
  early.release();
  await settle();
  server.answers["spaces/list"] = answer;
  server.signal({ type: "roster" });
  await vi.waitFor(() => expect(summary()?.waiting).toBe(0), SLOW);
  expect(JSON.stringify(shown.slice(before))).not.toContain("Already decided");
}, 20_000);

it("shows nothing once nobody is signed in", async () => {
  const server = standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
  await openApp("/app/artifacts");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  server.session.user = "";
  const { authClient } = await import("../../lib/auth/auth");
  await act(async () => authClient.$store.notify("$sessionSignal"));
  await vi.waitFor(() => expect(document.querySelector(".look-bar")).toBeNull(), SLOW);
  await settle();
  expect(shown.at(-1)).toBeNull();
}, 20_000);

it("empties when a later read fails, until the server answers again", async () => {
  const server = standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
  await openApp("/app/artifacts");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  const answer = server.answers["dashboard/list"]!;
  server.answers["dashboard/list"] = () => Promise.reject(new Error("offline"));
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(shown.at(-1)).toBeNull(), SLOW);
  server.answers["dashboard/list"] = answer;
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
}, 20_000);

it.each(["/app", "/app/quotes"])(
  "keeps nothing of the last person at %s when another account takes over the window",
  async (path) => {
    const server = standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
    localStorage.setItem("secondfire.look.user-2", "new");
    await openApp(path);
    await vi.waitFor(() => expect(names()).toEqual(["Quotes"]), SLOW);
    const before = shown.length;
    // The next account's server never answers.
    for (const name of Object.keys(server.answers))
      server.answers[name] = () => new Promise(() => {});
    server.session.user = "user-2";
    const { authClient } = await import("../../lib/auth/auth");
    await act(async () => authClient.$store.notify("$sessionSignal"));
    await vi.waitFor(() => expect(shown.length).toBeGreaterThan(before), SLOW);
    await settle();
    await settle();
    expect(shown.slice(before).filter(Boolean)).toEqual([]);
    expect(menus.flat()).toEqual([]);
    expect(badges.filter(Boolean)).toEqual([]);
  },
  30_000,
);

it("gives the menu back to the current look only with what is read after it is chosen", async () => {
  const bots = [quotes];
  const server = standInServer({ bots, cards: [card(quotes, "Send the quote")] });
  await openApp("/app/quotes");
  await vi.waitFor(() => expect(names()).toEqual(["Quotes"]), SLOW);
  // The network is still slow after an unlock when the person turns the new look off.
  const early = holdReads(server);
  unlock();
  await early.allAsked();
  early.later();
  bots.splice(0, 1, bot("agenda", "Agenda"));
  const before = shown.length;
  const { setNewLook } = await import("../look-choice");
  await act(async () => setNewLook(USER, false));
  await vi.waitFor(() => expect(names()).toEqual(["Agenda"]), SLOW);
  expect(shown.at(-1)).toMatchObject({ activity: null, unread: 0 });
  expect(JSON.stringify(shown.slice(before))).not.toContain("Quotes");
  const told = menus.length;
  early.release();
  await settle();
  await settle();
  // From here on the page tells the menu by itself, and nothing older than the change.
  expect(menus.slice(told).flat()).not.toContain("Quotes");
  bots.push(bot("orders", "Orders"));
  server.signal({ type: "roster" });
  await vi.waitFor(() => expect(menus.at(-1)).toContain("Orders"), SLOW);
}, 30_000);

it("gives the menu back with nothing older than a lock that comes meanwhile", async () => {
  const bots = [quotes];
  const server = standInServer({ bots, cards: [card(quotes, "Send the quote")] });
  await openApp("/app/quotes");
  await vi.waitFor(() => expect(names()).toEqual(["Quotes"]), SLOW);
  const early = holdReads(server);
  const { setNewLook } = await import("../look-choice");
  await act(async () => setNewLook(USER, false));
  await settle();
  // The chats read their own list too, and that answer is late as well.
  bots.push(bot("orders", "Orders"));
  server.signal({ type: "roster" });
  await settle();
  lock();
  early.later();
  bots.splice(0, 2, bot("agenda", "Agenda"));
  unlock();
  await vi.waitFor(() => expect(names()).toEqual(["Agenda"]), SLOW);
  const told = menus.length;
  early.release();
  await settle();
  await settle();
  expect(menus.slice(told).flat()).not.toContain("Orders");
}, 30_000);

/**
 * The server stamps every name with the order it was asked in, so a report tells how old it is.
 * Whatever the order, nothing asked before the last closing shows after it.
 */
it("tells nothing older than the last closing, in any order", async () => {
  let person = USER;
  let mode: "at once" | "held" | "failing" = "at once";
  const waiting: (() => void)[] = [];
  const server = standInServer({});
  for (const name of READS) {
    const answer = server.answers[name]!;
    server.answers[name] = async (input) => {
      const begun = ++answersBegun;
      const by = bot(`b${begun}`, `${person} ${begun}`, { unread: true });
      const failing = mode === "failing";
      const value = structuredClone(answer(input)) as { spaces: object[] };
      if (mode === "held") await new Promise<void>((resolve) => waiting.push(resolve));
      if (failing) throw new Error("offline");
      if (name === "dashboard/list")
        return { ...value, items: [card(by, by.name)], pendingCount: 1 };
      if (name === "runs/list") return { runs: [run(by, "running", by.name)] };
      const spaces = value.spaces.map((space) => ({ ...space, bots: [by] }));
      return { ...value, current: spaces[0], spaces };
    };
  }
  localStorage.setItem("secondfire.look.user-2", "new");
  await openApp("/app/artifacts");
  const { authClient } = await import("../../lib/auth/auth");
  const { setNewLook } = await import("../look-choice");
  await vi.waitFor(() => expect(shown.at(-1)).not.toBeNull(), SLOW);
  const pause = () => vi.advanceTimersByTimeAsync(20);
  const steps: Record<string, () => unknown> = {
    lock,
    unlock,
    // The page learns of it when the server says who is signed in.
    person: async () => {
      person = person === USER ? "user-2" : USER;
      server.session.user = person;
      authClient.$store.notify("$sessionSignal");
      await pause();
      await pause();
    },
    unmount: async () => {
      setNewLook(person, false);
      await pause();
      setNewLook(person, true);
    },
    slow: () => {
      mode = "held";
    },
    fail: () => {
      mode = "failing";
    },
    fast: () => {
      mode = "at once";
    },
    "first answer": () => waiting.shift()?.(),
    "last answer": () => waiting.pop()?.(),
    signal: () => {
      server.signal({ type: "roster" });
      server.signal({ type: "runs" });
    },
  };
  const names = Object.keys(steps);
  let seed = 174;
  const random = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * below);
  };
  const taken: string[] = [];
  let told = 0;
  for (let turn = 0; turn < 250; turn++) {
    const name = names[random(names.length)]!;
    taken.push(name);
    const before = shown.length;
    await act(async () => {
      await steps[name]!();
      // Some steps follow so closely that nothing is answered between them.
      if (random(3)) await pause();
    });
    const order = taken.slice(-12).join(", ");
    if (["lock", "unlock", "person", "unmount"].includes(name))
      expect(shown.slice(before), order).toContain(null);
    if (away) expect(shown.at(-1), order).toBeNull();
    expect(stale, order).toEqual([]);
    told += shown.slice(before).filter((report) => report?.activity).length;
  }
  // The orders above did show something, and once all is well again it shows by itself.
  expect(told).toBeGreaterThan(20);
  mode = "at once";
  unlock();
  for (const answer of waiting.splice(0)) answer();
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  expect(stale).toEqual([]);
}, 60_000);
