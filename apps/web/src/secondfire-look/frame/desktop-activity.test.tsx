// @vitest-environment jsdom
import type { DesktopActivity, DesktopRecentBot } from "@secondfire/contracts";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bot, card, endWindow, openApp, standInServer, startWindow } from "../look.test-support";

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
let sent: (DesktopActivity | null)[];
let menus: string[][];
let badges: number[];
let round: number;
let follow: (target: string) => void;
let unlocked: () => void;

const summary = () => sent.at(-1);
const names = () => menus.at(-1);

beforeEach(() => {
  startWindow();
  sent = [];
  menus = [];
  badges = [];
  round = 0;
  desktop.bridge = {
    platform: "darwin",
    badge: { set: async (count: number) => badges.push(count) },
    tray: {
      setRecentBots: async (bots: DesktopRecentBot[]) => {
        menus.push(bots.map(({ name }) => name));
      },
      onOpenBot: () => () => {},
    },
    activity: {
      begin: async () => {
        sent.push(null);
        return round;
      },
      set: async (activity: DesktopActivity | null) => {
        sent.push(activity);
      },
      onOpen: (listener: (target: string) => void) => {
        follow = listener;
        return () => {};
      },
      onRead: (listener: () => void) => {
        unlocked = () => {
          round++;
          listener();
        };
        return () => {};
      },
    },
  };
});
afterEach(() => {
  endWindow();
  desktop.bridge = undefined;
});

/** An answer that waits to be given. */
function later<T>() {
  let give: (value: T) => void = () => {};
  const answer = new Promise<T>((resolve) => {
    give = resolve;
  });
  return { answer, give };
}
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

it("empties the Mac app before reading again, and cuts no character in half", async () => {
  const title = `${"A".repeat(198)}\u{1F600}B`;
  standInServer({ bots: [quotes], cards: [card(quotes, title)] });
  await openApp("/app/artifacts");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  expect(summary()?.requests[0]?.title).toBe(`${"A".repeat(198)}\u2026`);
  const before = sent.length;
  unlocked();
  expect(sent[before]).toBeNull();
  await vi.waitFor(() => expect(summary()).toMatchObject({ round: 1, waiting: 1 }), SLOW);
}, 20_000);

it("does not tell what a read begun before the unlock found, even when its answer comes after", async () => {
  const server = standInServer({ bots: [quotes], cards: [card(quotes, "Already decided")] });
  const decided = server.answers["dashboard/list"]!;
  const old = later<unknown>();
  let asked = 0;
  server.answers["dashboard/list"] = (input) =>
    ++asked === 1 ? old.answer : { ...(decided(input) as object), items: [], pendingCount: 0 };
  await openApp("/app/artifacts");
  await vi.waitFor(() => expect(asked).toBe(1), SLOW);
  unlocked();
  await settle();
  old.give(decided({ home: "yes" }));
  await vi.waitFor(() => expect(summary()).toMatchObject({ round: 1, waiting: 0 }), SLOW);
  expect(sent.filter((activity) => activity?.waiting)).toEqual([]);
}, 20_000);

it("stays empty while the read after the unlock fails, without asking over and over", async () => {
  const server = standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
  await openApp("/app/artifacts");
  await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
  const answer = server.answers["runs/list"]!;
  server.answers["runs/list"] = () => Promise.reject(new Error("offline"));
  const before = server.requests.length;
  unlocked();
  await settle();
  await settle();
  expect(summary()).toBeNull();
  expect(server.requests.length - before).toBeLessThan(10);
  server.answers["runs/list"] = answer;
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(summary()).toMatchObject({ round: 1, waiting: 1 }), SLOW);
}, 20_000);

it.each(["/app", "/app/quotes"])(
  "names no bot at %s after the unlock until the bots are read again",
  async (path) => {
    const server = standInServer({ bots: [quotes] });
    await openApp(path);
    await vi.waitFor(() => expect(names()).toEqual(["Quotes"]), SLOW);
    await vi.waitFor(() => expect(summary()).not.toBeNull(), SLOW);
    expect(badges.at(-1)).toBe(1);
    const roster = server.answers["spaces/list"]!;
    const next = later<void>();
    server.answers["spaces/list"] = async (input) => {
      await next.answer;
      const list = roster(input) as { current: object; spaces: object[] };
      const bots = [bot("agenda", "Agenda")];
      return {
        ...list,
        current: { ...list.current, bots },
        spaces: list.spaces.map((space) => ({ ...space, bots })),
      };
    };
    const before = menus.length;
    unlocked();
    await settle();
    expect(names()).toEqual([]);
    next.give();
    await vi.waitFor(() => expect(names()).toEqual(["Agenda"]), SLOW);
    expect(badges.at(-1)).toBe(0);
    expect(menus.slice(before).flat()).not.toContain("Quotes");
  },
  30_000,
);

it.each(["/app", "/app/quotes"])(
  "keeps nothing of the last person at %s when another account takes over the window",
  async (path) => {
    const server = standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
    localStorage.setItem("secondfire.look.user-2", "new");
    await openApp(path);
    await vi.waitFor(() => expect(names()).toEqual(["Quotes"]), SLOW);
    await vi.waitFor(() => expect(summary()?.waiting).toBe(1), SLOW);
    expect(badges.at(-1)).toBe(1);
    const before = menus.length;
    const counted = badges.length;
    const told = sent.length;
    // The next account's server never answers.
    for (const name of Object.keys(server.answers))
      server.answers[name] = () => new Promise(() => {});
    server.session.user = "user-2";
    const { authClient } = await import("../../lib/auth/auth");
    await act(async () => authClient.$store.notify("$sessionSignal"));
    await vi.waitFor(() => expect(menus.length).toBeGreaterThan(before), SLOW);
    await settle();
    await settle();
    expect(menus.slice(before).flat()).toEqual([]);
    expect(badges.slice(counted).filter(Boolean)).toEqual([]);
    expect(badges.at(-1)).toBe(0);
    expect(sent.slice(told).filter(Boolean)).toEqual([]);
  },
  30_000,
);
