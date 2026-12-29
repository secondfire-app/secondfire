import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { desktop } from "../desktop-state.js";
import { registerDesktopTrayQuickAsk } from "../system/tray-quick-ask.js";
import { appPage, mac, NOTHING, power, readable, reportOf } from "./activity.test-support.js";

vi.mock("electron", async () => (await import("./activity.test-support.js")).electron);
vi.mock("../ipc/ipc.js", async () => (await import("./activity.test-support.js")).ipc);
vi.mock("./activity-notch.js", async () => (await import("./activity.test-support.js")).notch);
vi.mock("./activity-panel.js", async () => (await import("./activity.test-support.js")).panel);
vi.mock(
  "../mini-chat/install.js",
  async () => (await import("./activity.test-support.js")).miniChat,
);

let page: ReturnType<typeof appPage>;

async function startMac() {
  Object.assign(mac, { title: "", dock: 0, idle: "active", housing: true });
  Object.assign(mac, {
    menu: undefined,
    open: undefined,
    owned: undefined,
    strip: null,
    panel: null,
  });
  page = appPage();
  registerDesktopTrayQuickAsk(vi.fn(), {
    platform: "darwin",
    systemRelease: "25.0.0",
  }).startTray();
  await Promise.resolve();
}
beforeEach(startMac);
afterEach(() => {
  desktop.mainWindow = null;
});

const read = (name = "Anna") => page.report(reportOf(page.begin(), name));
const SHOWN = {
  title: "2",
  dock: 3,
  menu: ["Anna asks", "All requests", "Show activity in the notch", "Anna"],
  open: [],
  strip: ["Anna asks"],
  panel: [],
};
const ALWAYS = { ...NOTHING, title: "4", dock: 4, menu: ["Marta"] };
const askedAgain = () =>
  page.sender.send.mock.calls.filter(([channel]) => channel === "desktop.activity.read").length;
const openMenu = () => mac.clicks.get("right-click")?.({}, {});
const click = (label: string) =>
  mac.menu?.rows.find((row) => row.label === label)?.click?.(null as never, undefined, {} as never);

describe("a page that reports", () => {
  it("shows its bots, its requests and both numbers together, and none before", () => {
    const round = page.begin();
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(NOTHING);
    expect(page.report(reportOf(round, "Anna"))).toBe(true);
    expect(readable()).toEqual(SHOWN);
    // What comes with no round is no part of it.
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(SHOWN);
  });

  it("drops what it had when it sends something that cannot be read, and may try again", () => {
    const round = page.begin();
    page.report(reportOf(round, "Anna"));
    expect(page.report({ ...reportOf(round, "Anna"), unread: -1 })).toBe(false);
    expect(readable()).toEqual(NOTHING);
    page.report(reportOf(round, "Anna"));
    expect(readable()).toEqual(SHOWN);
  });

  it.each([
    ["lock-screen", "unlock-screen"],
    ["suspend", "resume"],
    ["user-did-resign-active", "user-did-become-active"],
  ])("shows nothing from %s until a report begun after the return", (leave, back) => {
    const before = page.begin();
    page.report(reportOf(before, "Anna"));
    power(leave);
    expect(readable()).toEqual(NOTHING);
    const during = page.begin();
    page.report(reportOf(during, "Anna"));
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(NOTHING);
    power(back);
    expect(askedAgain()).toBe(1);
    for (const round of [before, during]) expect(page.report(reportOf(round, "Anna"))).toBe(false);
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(NOTHING);
    read();
    expect(readable()).toEqual(SHOWN);
  });

  it("waits for the last of the absences to end", () => {
    read();
    power("lock-screen", "suspend", "resume");
    read();
    expect(readable()).toEqual(NOTHING);
    expect(askedAgain()).toBe(0);
    power("unlock-screen");
    read();
    expect(readable()).toEqual(SHOWN);
  });

  it("refuses a report of the round before the last one, even with no absence between", () => {
    const first = page.begin();
    page.begin();
    page.report(reportOf(first, "Anna"));
    expect(readable()).toEqual(NOTHING);
  });

  it("shows nothing under a cover no event tells of, and reads again once it is gone", () => {
    read();
    mac.idle = "locked";
    expect(read()).toBe(false);
    expect(readable()).toEqual(NOTHING);
    page.window("focus");
    expect(askedAgain()).toBe(0);
    mac.idle = "active";
    page.window("focus");
    expect(askedAgain()).toBe(1);
  });

  it.each([
    ["stops reporting", () => page.begin()],
    ["is loaded again", () => page.emit("did-navigate")],
    ["crashes", () => page.emit("render-process-gone")],
  ])("stays empty when it %s, and gives nothing of the last menu back", (_what, happen) => {
    page.tellMenu("Marta", 4);
    read();
    power("lock-screen", "unlock-screen");
    happen();
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(NOTHING);
    power("lock-screen");
    expect(readable()).toEqual(NOTHING);
  });

  it("shows nothing of a page that is no longer in the app's window", () => {
    read();
    appPage();
    page.window("focus");
    expect(readable()).toMatchObject({ strip: [], panel: [] });
    page.emit("destroyed");
    expect(readable()).toEqual(NOTHING);
  });
});

describe("the menu that is open", () => {
  /** Opened by the symbol itself, or by the app when the left button is for the panel. */
  it.each([true, false])("closes with the guard (camera housing: %s)", (housing) => {
    for (const close of [
      () => power("lock-screen"),
      () => page.begin(),
      () => page.emit("did-navigate"),
      () => page.emit("render-process-gone"),
    ]) {
      mac.housing = housing;
      // Only bots: nothing waits and nobody works.
      page.report({
        ...reportOf(page.begin(), "Anna"),
        activity: {
          ...reportOf(0, "Anna").activity!,
          ...(housing && { waiting: 0, requests: [] }),
        },
      });
      if (housing) mac.open = mac.owned;
      else openMenu();
      expect(readable().open).toContain("Anna");
      close();
      expect(mac.open).toBeUndefined();
      expect(readable()).toEqual(NOTHING);
      power("unlock-screen");
    }
  });

  it("stays up while the page reports, and gives the left button back once it closes", async () => {
    mac.housing = false;
    const round = page.begin();
    page.report(reportOf(round, "Anna"));
    openMenu();
    const up = mac.open;
    page.report(reportOf(round, "Anna", 5));
    expect(mac.open).toBe(up);
    mac.clicks.get("click")?.({}, {});
    expect(readable().panel).toEqual([]);
    mac.open = undefined;
    up?.closed();
    await new Promise(setImmediate);
    expect(mac.owned).toBeUndefined();
    mac.clicks.get("click")?.({}, {});
    expect(readable().panel).toEqual(["Anna asks"]);
  });

  it("opens no bot and no request from its old rows while closed", () => {
    read();
    const old = mac.menu;
    power("lock-screen");
    page.sender.send.mockClear();
    for (const { click: choose } of old?.rows.slice(0, 7) ?? [])
      choose?.({ checked: true } as never, undefined, {} as never);
    expect(page.sender.send).not.toHaveBeenCalled();
    power("unlock-screen");
    read();
    page.sender.send.mockClear();
    click("Anna");
    expect(page.sender.send).toHaveBeenCalledWith("desktop.tray.openBot", "anna");
  });
});

it("clears the number at once while the menu bar chat is in front of the symbol", () => {
  read();
  mac.cover(true);
  power("lock-screen");
  expect(readable()).toEqual(NOTHING);
  mac.cover(false);
  expect(mac.title).toBe("");
});

describe("the current look", () => {
  it("keeps the menu and the numbers as they always were", () => {
    page.tellMenu("Marta", 4);
    expect(page.leave()).toBeNull();
    for (const event of ["lock-screen", "unlock-screen", "suspend", "resume"]) {
      power(event);
      expect(readable()).toEqual(ALWAYS);
    }
    expect(page.sender.send).not.toHaveBeenCalled();
    mac.cover(true);
    page.tellMenu("Marta", 5);
    expect(mac.title).toBe("4");
  });

  it("takes the menu back only with what was read after it asked", () => {
    read();
    page.tellMenu("Marta", 4);
    const early = page.leave()!;
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(NOTHING);
    power("lock-screen");
    const back = (round: number) =>
      page.report({ ...reportOf(round, "Lucia", 0, 1), activity: null });
    back(early);
    back(page.leave()!);
    expect(readable()).toEqual(NOTHING);
    power("unlock-screen");
    back(early);
    expect(readable()).toEqual(NOTHING);
    back(page.leave()!);
    expect(readable()).toEqual({ ...NOTHING, title: "1", dock: 1, menu: ["Lucia"] });
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(ALWAYS);
    power("lock-screen");
    expect(readable()).toEqual(ALWAYS);
  });
});

describe("what the menu bar symbol opens", () => {
  const opensPanel = () => mac.owned === undefined;

  it("follows the window from screen to screen", () => {
    read();
    expect(opensPanel()).toBe(false);
    mac.housing = false;
    page.window("move");
    expect(opensPanel()).toBe(true);
    mac.housing = true;
    page.window("move");
    expect(opensPanel()).toBe(false);
  });

  it("is the panel as soon as the strip could not be drawn", () => {
    read();
    mac.stripFailed();
    expect(opensPanel()).toBe(true);
  });
});

/**
 * Every order of what can happen to a Mac and to the page, checked after each step against one
 * rule: closed, nothing shows; open, nothing read before the last closing does.
 */
describe("in any order", () => {
  type Reading = { round: number; begun: number; person: string };
  let now: number;
  let closedAt: number;
  let away: Set<string>;
  let mounted: boolean;
  let person: string;
  let reading: Reading[];
  let answered: boolean;

  const closing = () => {
    closedAt = ++now;
    answered = false;
  };
  const begin = () => {
    closing();
    reading.push({ round: page.begin(), begun: ++now, person });
  };
  const answer = (index: number) => {
    const [found] = reading.splice(index, 1);
    if (!found) return;
    const { round, begun } = found;
    const stamp = `${found.person}-${begun}`;
    if (page.report(reportOf(round, stamp, begun, begun))) answered = true;
  };
  const leave = (event: string, why: string) => () => {
    power(event);
    away.add(why);
    closing();
  };
  const back = (event: string, why: string) => () => {
    page.sender.send.mockClear();
    power(event);
    away.delete(why);
    if (away.size) return;
    closing();
    if (mounted && askedAgain()) begin();
  };
  const steps: Record<string, () => void> = {
    lock: leave("lock-screen", "locked"),
    unlock: back("unlock-screen", "locked"),
    sleep: leave("suspend", "asleep"),
    wake: back("resume", "asleep"),
    "other user": leave("user-did-resign-active", "elsewhere"),
    "this user": back("user-did-become-active", "elsewhere"),
    "other person": () => {
      person = person === "Anna" ? "Bruno" : "Anna";
      if (mounted) begin();
    },
    unmount: () => {
      if (!mounted) return;
      mounted = false;
      page.begin();
      closing();
    },
    mount: () => {
      if (mounted) return;
      mounted = true;
      begin();
    },
    load: () => {
      page.emit("did-navigate");
      closing();
      mounted = true;
      begin();
    },
    "first answer": () => answer(0),
    "last answer": () => answer(reading.length - 1),
    failure: () => void reading.shift(),
    "old list": () => page.tellMenu(`${person}-0`, 1),
    "open menu": () => {
      if (mac.owned) mac.open = mac.owned;
      else openMenu();
    },
  };
  const names = Object.keys(steps);

  async function start() {
    await startMac();
    now = 0;
    away = new Set();
    mounted = true;
    person = "Anna";
    reading = [];
    begin();
    answer(0);
  }
  function follow(order: string[]) {
    for (const [index, name] of order.entries()) {
      steps[name]!();
      const shown = readable();
      const at = order.slice(0, index + 1).join(", ");
      const open = answered && away.size === 0;
      if (!open) {
        expect(shown, at).toEqual(NOTHING);
        continue;
      }
      expect(shown.menu, at).not.toEqual([]);
      const stamps = [...shown.menu, ...shown.open, ...shown.strip, ...shown.panel].flatMap(
        (row) => row.match(/(\w+)-(\d+)/)?.slice(1) ?? [],
      );
      for (const word of stamps)
        if (/^\d+$/.test(word)) expect(Number(word), at).toBeGreaterThan(closedAt);
        else expect(word, at).toBe(person);
      expect(shown.dock, at).toBeGreaterThan(closedAt);
      if (shown.title !== "99+") expect(Number(shown.title), at).toBeGreaterThan(closedAt);
    }
  }

  it("holds for every three steps", async () => {
    for (const first of names)
      for (const second of names)
        for (const third of names) {
          await start();
          follow([first, second, third, "last answer"]);
        }
  });

  it("holds for long runs", async () => {
    let seed = 174;
    const pick = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return names[Math.floor((seed / 2147483648) * names.length)]!;
    };
    for (let run = 0; run < 400; run++) {
      mac.housing = run % 2 === 0;
      await start();
      follow(Array.from({ length: 30 }, pick));
    }
  });
});
