import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

let page: ReturnType<typeof appPage>;

async function startMac() {
  resetMac();
  page = appPage();
  const tray = registerDesktopTrayQuickAsk(vi.fn(), {
    platform: "darwin",
    systemRelease: "25.0.0",
  });
  tray.startTray();
  mac.refreshMenu = tray.refreshMenu;
  await Promise.resolve();
}
beforeEach(startMac);
afterEach(() => {
  desktop.mainWindow = null;
});

const read = (name = "Anna") => page.report(reportOf(page.begin(), name));
const SHOWN = {
  ...NOTHING,
  title: "2",
  dock: 3,
  menu: ["Anna asks", "All requests", "Show activity in the notch", "Anna"],
  strip: ["Anna asks"],
};
const ALWAYS = { ...NOTHING, title: "4", dock: 4, menu: ["Marta"] };
const askedAgain = (who = page) =>
  who.sender.send.mock.calls.filter(([channel]) => channel === "desktop.activity.read").length;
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
    expect(page.begin()).toBe(-1);
    page.report(reportOf(before, "Anna"));
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(NOTHING);
    power(back);
    expect(askedAgain()).toBe(1);
    expect(page.report(reportOf(before, "Anna"))).toBe(false);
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
  it.each([
    ["lock-screen", "unlock-screen"],
    ["suspend", "resume"],
    ["user-did-resign-active", "user-did-become-active"],
  ])("shows nothing from %s to %s, and then what it last had", (leave, back) => {
    page.tellMenu("Marta", 4);
    mac.open = mac.owned;
    expect(page.leave()).toBeNull();
    power(leave);
    expect(readable()).toEqual(NOTHING);
    page.tellMenu("Marta", 5);
    expect(readable()).toEqual(NOTHING);
    power(back);
    expect(readable()).toEqual({ ...ALWAYS, title: "5", dock: 5 });
    expect(page.sender.send).not.toHaveBeenCalled();
  });

  it("keeps the number still under the menu bar chat, as it always did", () => {
    page.tellMenu("Marta", 4);
    mac.cover(true);
    page.tellMenu("Marta", 5);
    expect(mac.title).toBe("4");
    mac.cover(false);
    expect(mac.title).toBe("5");
  });

  it("closes the menu the app opened itself, with the menu bar chat on the left button", () => {
    mac.chat.installed = true;
    page.tellMenu("Marta", 4);
    openMenu();
    expect(readable().open).toEqual(["Marta"]);
    power("lock-screen");
    expect(readable()).toEqual(NOTHING);
  });

  it("comes back by itself from a cover no event tells of", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    mac.idle = "locked";
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(NOTHING);
    vi.advanceTimersByTime(5000);
    expect(readable()).toEqual(NOTHING);
    mac.idle = "active";
    vi.advanceTimersByTime(1000);
    expect(readable()).toEqual(ALWAYS);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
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
    expect(page.leave()).toBe(-1);
    expect(readable()).toEqual(NOTHING);
    power("unlock-screen");
    back(early);
    expect(readable()).toEqual(NOTHING);
    back(page.leave()!);
    expect(readable()).toEqual({ ...NOTHING, title: "1", dock: 1, menu: ["Lucia"] });
    page.tellMenu("Marta", 4);
    expect(readable()).toEqual(ALWAYS);
  });
});

describe("with two windows", () => {
  let other: ReturnType<typeof appPage>;
  beforeEach(() => {
    other = appPage({ front: false });
  });
  const reads = (who: typeof page, name: string, waiting?: number, unread?: number) =>
    who.report(reportOf(who.begin(), name, waiting, unread));

  it("empties the Dock of a window in the current look behind the one that reports", () => {
    reads(page, "Anna", 2, 3);
    other.tellMenu("Bruno", 4);
    expect(readable()).toEqual({ ...SHOWN, dock: 7 });
    power("lock-screen");
    expect(readable()).toEqual(NOTHING);
    other.tellMenu("Bruno", 5);
    expect(readable()).toEqual(NOTHING);
    power("unlock-screen");
    // The one in front waits for its reads, and only the other one's number is of now.
    expect(readable()).toEqual({ ...NOTHING, dock: 5 });
    reads(page, "Anna", 2, 3);
    expect(readable()).toEqual({ ...SHOWN, dock: 8 });
  });

  it("sums in the Dock only what may show, and leaves the rest to the window in front", () => {
    reads(page, "Anna", 2, 3);
    reads(other, "Bruno", 6, 4);
    expect(readable()).toEqual({ ...SHOWN, dock: 7 });
    power("lock-screen", "unlock-screen");
    reads(other, "Bruno", 6, 4);
    expect(readable()).toEqual({ ...NOTHING, dock: 4 });
    openMenu();
    mac.open ??= mac.owned;
    const up = mac.open;
    other.begin();
    // What happens behind closes nothing in front.
    expect(mac.open).toBe(up);
    expect(readable().dock).toBe(0);
  });

  it("starts anew when another window comes to the front", async () => {
    reads(page, "Anna", 2, 3);
    reads(other, "Bruno", 6, 4);
    mac.open = mac.owned;
    await other.toFront();
    expect(readable()).toEqual(NOTHING);
    expect([askedAgain(page), askedAgain(other)]).toEqual([1, 1]);
    reads(other, "Bruno", 6, 4);
    expect(readable()).toMatchObject({ title: "6", dock: 4, strip: ["Bruno asks"] });
    expect(readable().menu).not.toContain("Anna");
  });

  it("puts beside the symbol only the numbers of windows in the look of the one in front", async () => {
    reads(page, "Anna", 2, 3);
    other.tellMenu("Bruno", 5);
    await other.toFront();
    expect(readable()).toEqual({ ...NOTHING, title: "5", dock: 5, menu: ["Bruno"] });
    reads(page, "Anna", 2, 3);
    expect(readable()).toEqual({ ...NOTHING, title: "5", dock: 8, menu: ["Bruno"] });
    await page.toFront();
    expect(readable()).toEqual({ ...NOTHING, dock: 5 });
  });

  it("sums every window beside the symbol where none reports, as it always did", async () => {
    page.tellMenu("Marta", 4);
    other.tellMenu("Bruno", 5);
    expect(readable()).toEqual({ ...NOTHING, title: "9", dock: 9, menu: ["Marta"] });
    await other.toFront();
    expect(readable()).toEqual({ ...NOTHING, title: "9", dock: 9, menu: ["Bruno"] });
  });

  it("closes the menu the app opened itself when the window changes, where none reports", async () => {
    mac.chat.installed = true;
    page.tellMenu("Marta", 4);
    openMenu();
    expect(readable().open).toEqual(["Marta"]);
    await other.toFront();
    expect(readable().open).toEqual([]);
  });

  it("follows the strip's window once it comes to the front", async () => {
    reads(other, "Bruno");
    await other.toFront();
    reads(other, "Bruno");
    mac.housing = false;
    other.window("move");
    expect(readable().strip).toEqual([]);
  });
});

describe("a page on its way out", () => {
  it("closes when the load begins, and takes nothing more from the document before", () => {
    const round = page.begin();
    page.report(reportOf(round, "Anna"));
    page.emit("did-start-navigation", { isMainFrame: false, isSameDocument: false });
    page.emit("did-start-navigation", { isMainFrame: true, isSameDocument: true });
    expect(readable()).toEqual(SHOWN);
    page.reload();
    expect(readable()).toEqual(NOTHING);
    expect(page.report(reportOf(round, "Anna"))).toBe(false);
    expect(page.begin()).toBe(-1);
    power("lock-screen", "unlock-screen");
    expect(askedAgain()).toBe(0);
    page.emit("did-navigate");
    page.emit("did-stop-loading");
    expect(askedAgain()).toBe(0);
    read();
    expect(readable()).toEqual(SHOWN);
  });

  it("reads again when no other document came", () => {
    read();
    page.reload();
    page.emit("did-stop-loading");
    expect(readable()).toEqual(NOTHING);
    expect(askedAgain()).toBe(1);
    read();
    expect(readable()).toEqual(SHOWN);
    page.emit("did-stop-loading");
    expect(readable()).toEqual(SHOWN);
  });

  it("closes as the person signs out, until another document is there", () => {
    const round = page.begin();
    page.report(reportOf(round, "Anna"));
    page.depart();
    expect(readable()).toEqual(NOTHING);
    page.report(reportOf(round, "Anna"));
    page.cookie();
    page.reload();
    page.emit("did-stop-loading");
    expect(page.begin()).toBe(-1);
    expect(readable()).toEqual(NOTHING);
    expect(askedAgain()).toBe(0);
    page.emit("did-navigate");
    read();
    expect(readable()).toEqual(SHOWN);
  });

  it("closes when the cookie of who is signed in changes, and reads again", () => {
    read();
    page.cookie("another");
    page.cookie(undefined, "elsewhere.example.test");
    expect(readable()).toEqual(SHOWN);
    page.cookie();
    expect(readable()).toEqual(NOTHING);
    expect(askedAgain()).toBe(1);
  });

  it("leaves a page in the current look as it was", () => {
    page.tellMenu("Marta", 4);
    page.reload();
    page.depart();
    page.cookie();
    expect(readable()).toEqual(ALWAYS);
  });
});

describe("the menu bar chat", () => {
  beforeEach(() => {
    mac.chat.installed = true;
    mac.housing = true;
  });
  const chatClick = () => mac.clicks.get("click")?.({}, {});

  it("does not open while the page in front has nothing to show", () => {
    read();
    chatClick();
    expect(readable().chat).toBe(true);
    power("lock-screen");
    expect(readable()).toEqual(NOTHING);
    chatClick();
    power("unlock-screen");
    chatClick();
    expect(readable().chat).toBe(false);
    read();
    chatClick();
    expect(readable().chat).toBe(true);
  });

  it("closes with the screen in the current look, and opens again after it", () => {
    page.tellMenu("Marta", 4);
    chatClick();
    power("lock-screen");
    expect(readable()).toEqual(NOTHING);
    chatClick();
    expect(readable().chat).toBe(false);
    power("unlock-screen");
    chatClick();
    expect(readable()).toEqual({ ...ALWAYS, chat: true });
  });
});

it.each(["reports", "is in the current look"])(
  "drops a click made before a closing when the page %s",
  (look) => {
    const show = () => (look === "reports" ? read() : page.tellMenu("Anna", 1));
    show();
    const old = mac.menu?.rows ?? [];
    power("lock-screen", "unlock-screen");
    show();
    page.sender.send.mockClear();
    for (const label of ["Anna", "Anna asks", "All requests"])
      old.find((row) => row.label === label)?.click?.(null as never, undefined, {} as never);
    expect(page.sender.send).not.toHaveBeenCalled();
    click("Anna");
    expect(page.sender.send).toHaveBeenCalledWith("desktop.tray.openBot", "anna");
  },
);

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
