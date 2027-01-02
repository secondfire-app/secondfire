import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { desktop } from "../desktop-state.js";
import { registerDesktopTrayQuickAsk } from "../system/tray-quick-ask.js";
import {
  appPage,
  mac,
  NOTHING,
  power,
  readable,
  reportOf,
  resetMac,
} from "./activity.test-support.js";

vi.mock("electron", async () => (await import("./activity.test-support.js")).electron);
vi.mock("../ipc/ipc.js", async () => (await import("./activity.test-support.js")).ipc);
vi.mock("./activity-notch.js", async () => (await import("./activity.test-support.js")).notch);
vi.mock("./activity-panel.js", async () => (await import("./activity.test-support.js")).panel);
vi.mock(
  "../mini-chat/install.js",
  async () => (await import("./activity.test-support.js")).miniChat,
);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setImmediate", "performance"] });
});
afterEach(() => {
  desktop.mainWindow = null;
  vi.useRealTimers();
});

/**
 * Two windows on one Mac, in every order of what can happen to them. After each step the same
 * questions are asked: with the shutter down nothing shows anywhere; what shows is of the window
 * in front and was asked after the last closing; and once all is well again it all comes back.
 */
type Look = "new" | "current";
type Reading = { round: number; begun: number; look: Look };

let now: number;
let away: Set<string>;
/** Whether an unlock came since the screen last went, and when it went. */
let unlocked: boolean;
let wentAt: number;
let front: number;
let windows: ReturnType<typeof openWindow>[];
/** A click made on a row that names a bot, and when. */
let queued: { press: () => void; at: number; by: number } | null;

function openWindow(index: number, look: Look) {
  const page = appPage({ front: index === front });
  return {
    page,
    name: index ? "Bruno" : "Anna",
    look,
    /** Asked of the server and not answered yet. */
    readings: [] as Reading[],
    /** Asked in a round that still holds, and refused by the server. */
    failed: [] as Reading[],
    closedAt: 0,
    /** What it has to show: when it was asked for, and the number that says so. */
    shows: null as { at: number; look: Look } | null,
    leaving: null as "document" | "account" | null,
    held: false,
    signals: 0,
  };
}
type Win = (typeof windows)[number];

const closes = (win: Win) => {
  win.closedAt = ++now;
  if (win.held) win.shows = null;
};

const onlyCovered = () => [...away].every((why) => why === "covered");
const isFree = () => mac.idle === "active" || (mac.idle === "unknown" && unlocked);
function goes(why: string) {
  unlocked = false;
  wentAt = performance.now();
  away.add(why);
  everyWindow(closes);
}
function comes() {
  away.clear();
  everyWindow(closes);
}
/** Anything a page says makes the Mac app ask the system for the screen. */
function asksForTheScreen() {
  if (!away.size && mac.idle === "locked") goes("covered");
  else if (away.size && onlyCovered() && isFree()) comes();
}

/** The page in this window begins to read, as its look has it. */
function begin(win: Win) {
  if (win.look === "current" && !win.held) return;
  asksForTheScreen();
  win.held = true;
  closes(win);
  const round = win.look === "new" ? win.page.begin() : win.page.leave()!;
  if (round < 0) return;
  win.readings.push({ round, begun: ++now, look: win.look });
}

/** Lets each page answer what the Mac app asked of it, as only a document that is there can. */
function hear() {
  for (const win of windows) {
    const asked = win.page.sender.send.mock.calls.filter(
      ([channel]) => channel === "desktop.activity.read",
    ).length;
    if (asked === win.signals) continue;
    win.signals = asked;
    begin(win);
  }
}

function answer(win: Win, index: number) {
  const [found] = win.readings.splice(index, 1);
  if (!found) return;
  const { round, begun, look } = found;
  asksForTheScreen();
  const report = reportOf(round, `${win.name}-${begun}`, begun, begun);
  if (!win.page.report(look === "new" ? report : { ...report, activity: null })) return;
  win.shows = { at: begun, look };
  if (look === "current") win.held = false;
}

const everyWindow = (happens: (win: Win) => void) => {
  for (const win of windows) happens(win);
};
const leave = (event: string, why: string) => () => {
  goes(why);
  power(event);
};
const back = (event: string, why: string) => () => {
  away.delete(why);
  if (why === "locked") unlocked = true;
  if (onlyCovered()) {
    if (isFree()) comes();
    else {
      wentAt = performance.now();
      away.add("covered");
    }
  }
  power(event);
};
/** The system's answer changes, and time enough goes by for it to be asked again. */
const says = (state: string) => () => {
  mac.idle = state;
  if (away.has("covered") && onlyCovered() && isFree()) comes();
  vi.advanceTimersByTime(1000);
};

const ofTheMac: Record<string, () => unknown> = {
  lock: leave("lock-screen", "locked"),
  unlock: back("unlock-screen", "locked"),
  sleep: leave("suspend", "asleep"),
  wake: back("resume", "asleep"),
  "other user": leave("user-did-resign-active", "elsewhere"),
  "this user": back("user-did-become-active", "elsewhere"),
  "the system says free": says("active"),
  "the system says locked": says("locked"),
  "the system says nothing": says("unknown"),
  "a press in the window": () => {
    if (away.size && performance.now() - wentAt >= 2000 && mac.idle !== "locked") comes();
    windows[front]!.page.press();
  },
  "other window": async () => {
    front = 1 - front;
    everyWindow(closes);
    await windows[front]!.page.toFront();
  },
  "open menu": () => {
    if (mac.owned) mac.open = mac.owned;
    else mac.clicks.get("right-click")?.({}, {});
  },
  "click the symbol": () => {
    if (!mac.owned) mac.clicks.get("click")?.({}, {});
  },
  "press a bot": () => {
    const row = mac.menu?.rows.find(({ label }) => /^\w+-\d+$/.test(label ?? ""));
    if (!row?.click) return;
    const press = () => row.click?.(null as never, undefined, {} as never);
    queued = { press, at: ++now, by: front };
  },
  "follow the press": () => {
    if (!queued) return;
    const { press, at, by } = queued;
    queued = null;
    const win = windows[front]!;
    const opened = () =>
      windows.flatMap(({ page }) =>
        page.sender.send.mock.calls.filter(([channel]) => channel === "desktop.tray.openBot"),
      ).length;
    const before = opened();
    press();
    const closedSince = win.closedAt > at || by !== front || away.size > 0;
    if (closedSince) expect(opened()).toBe(before);
  },
};
const ofAPage: Record<string, (win: Win) => void> = {
  "first answer": (win) => answer(win, 0),
  "last answer": (win) => answer(win, win.readings.length - 1),
  outage: (win) => win.failed.push(...win.readings.splice(0)),
  // The person comes back to the page: it asks once more, in the round it has.
  "after the outage": (win) => {
    for (const { round, look } of win.failed.splice(0))
      win.readings.push({ round, look, begun: ++now });
  },
  "other person": (win) => {
    if (win.look === "new") begin(win);
  },
  cookie: (win) => {
    if (win.held) closes(win);
    win.page.cookie();
  },
  "sign out": (win) => {
    if (win.held) {
      closes(win);
      win.leaving = "account";
    }
    win.page.depart();
  },
  "load again": (win) => {
    if (win.held) {
      closes(win);
      win.leaving ??= "document";
    }
    win.page.reload();
  },
  "the load stops": (win) => {
    if (win.leaving === "document") {
      closes(win);
      win.leaving = null;
    }
    win.page.emit("did-stop-loading");
  },
  "another document": (win) => {
    closes(win);
    win.leaving = null;
    win.shows = null;
    win.readings.length = 0;
    win.failed.length = 0;
    win.page.emit("did-navigate");
    win.page.emit("did-stop-loading");
    begin(win);
  },
  crash: (win) => {
    closes(win);
    win.leaving = null;
    win.shows = null;
    win.readings.length = 0;
    win.failed.length = 0;
    win.page.emit("render-process-gone");
  },
  "other look": (win) => {
    win.look = win.look === "new" ? "current" : "new";
    // The frame goes first, and says so.
    if (win.look === "current" && win.held) {
      closes(win);
      win.page.begin();
    }
    begin(win);
  },
  "its own list": (win) => {
    asksForTheScreen();
    const at = ++now;
    win.page.tellMenu(`${win.name}-${at}`, at);
    if (!win.held) win.shows = { at, look: "current" };
  },
};
const steps: Record<string, () => unknown> = { ...ofTheMac };
for (const [name, happens] of Object.entries(ofAPage)) {
  steps[`${name} in front`] = () => happens(windows[front]!);
  steps[`${name} behind`] = () => happens(windows[1 - front]!);
}
const names = Object.keys(steps);

async function start(looks: [Look, Look]) {
  resetMac();
  vi.clearAllTimers();
  now = 0;
  away = new Set();
  unlocked = false;
  wentAt = 0;
  front = 0;
  queued = null;
  windows = [openWindow(0, looks[0]), openWindow(1, looks[1])];
  const tray = registerDesktopTrayQuickAsk(vi.fn(), {
    platform: "darwin",
    systemRelease: "25.0.0",
  });
  tray.startTray();
  mac.refreshMenu = tray.refreshMenu;
  await Promise.resolve();
  for (const win of windows) {
    if (win.look === "new") begin(win);
    else ofAPage["its own list"]!(win);
    answer(win, 0);
  }
}

function check(at: string) {
  const seen = readable();
  if (away.size) return expect(seen, at).toEqual(NOTHING);
  const owner = windows[front]!;
  const numbers = windows.flatMap(({ shows }) => shows ?? []);
  expect(seen.dock, at).toBe(numbers.reduce((sum, shows) => sum + shows.at, 0));
  if (owner.held && !owner.shows) return expect({ ...seen, dock: 0 }, at).toEqual(NOTHING);
  const waiting = owner.held
    ? owner.shows!.at
    : numbers.reduce((sum, shows) => sum + (shows.look === "current" ? shows.at : 0), 0);
  expect(seen.title, at).toBe(waiting > 99 ? "99+" : waiting ? String(waiting) : "");
  // The current look tells nothing about a window whose document just went.
  if (!owner.shows) return expect(seen, at).toMatchObject({ menu: [], strip: [], panel: [] });
  const asked = owner.shows.at;
  if (owner.held) expect(asked, at).toBeGreaterThan(owner.closedAt);
  const words = [...seen.menu, ...seen.strip, ...seen.panel].join();
  expect(words, at).toContain(`${owner.name}-${asked}`);
  // A menu that stays up shows what it had when it opened, never of another window.
  for (const [, name, stamp] of [...words.matchAll(/(\w+)-(\d+)/g)]) {
    expect(name, at).toBe(owner.name);
    expect(Number(stamp), at).toBe(asked);
  }
  for (const row of seen.open) if (/-\d/.test(row)) expect(row, at).toContain(owner.name);
}

async function follow(order: string[]) {
  for (const [index, name] of order.entries()) {
    await steps[name]!();
    // What the Mac app asks of the pages reaches them after the step, and may ask again.
    for (let turn = 0; turn < 3; turn++) hear();
    check(order.slice(0, index + 1).join(", "));
  }
}

/** All is well again: whoever was away is back, the pages load and the server answers. */
async function recover(order: string[]) {
  const at = `${order.join(", ")}, and all is well again`;
  await follow(["the system says free", "unlock", "wake", "this user"]);
  for (const win of windows) {
    if (win.leaving) ofAPage["another document"]!(win);
    ofAPage["after the outage"]!(win);
    // A page that crashed is loaded again.
    if (win.held && !win.shows && !win.readings.length) ofAPage["another document"]!(win);
    if (!win.held && !win.shows) ofAPage["its own list"]!(win);
    while (win.readings.length) answer(win, win.readings.length - 1);
    expect(win.shows, at).not.toBeNull();
  }
  check(at);
}

const LOOKS: [Look, Look][] = [
  ["new", "new"],
  ["new", "current"],
  ["current", "new"],
  ["current", "current"],
];

it.each(LOOKS)(
  "holds for every two steps, with the %s look in front of the %s one",
  async (...looks) => {
    for (const first of names)
      for (const second of names) {
        await start(looks);
        await follow([first, second]);
        await recover([first, second]);
      }
  },
);

it.each(LOOKS)(
  "holds for long runs that begin with the %s look in front of the %s one",
  async (...looks) => {
    let seed = 174 + LOOKS.findIndex((pair) => pair.join() === looks.join());
    const pick = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return names[Math.floor((seed / 2147483648) * names.length)]!;
    };
    for (let run = 0; run < 250; run++) {
      await start(looks);
      mac.housing = run % 2 === 0;
      mac.chat.installed = run % 3 === 0;
      const order = Array.from({ length: 40 }, pick);
      await follow(order);
      await recover(order);
    }
  },
);
