import type { DesktopActivity } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import {
  actionOf,
  activityMenu,
  notchBounds,
  notchPage,
  offered,
  panelPage,
  parseNotches,
} from "./activity-view.js";

const activity: DesktopActivity = {
  round: 0,
  labels: {
    needsYou: "Needs you",
    all: "All requests (1)",
    working: "Working now",
    open: "Open",
    notNow: "Not now",
    close: "Close",
    showInNotch: "Show activity in the notch",
    openApp: "Open Secondfire",
    quit: "Quit",
    minutes: "min",
  },
  waiting: 1,
  quiet: false,
  requests: [
    { id: "a:0", title: '<a href="x">Send</a>', bot: "Quotes", detail: "Quote", from: "Office" },
  ],
  working: [{ id: "run-1", name: "Quotes", detail: "Draft the quote" }],
};
const screen = { id: 1, width: 1512, left: 663, right: 664, height: 32 };

describe("desktop activity", () => {
  it("finds the camera housing only on a screen that has one", () => {
    const notches = parseNotches(
      JSON.stringify([screen, { id: 2, width: 2560, left: 0, right: 0, height: 0 }]),
    );
    expect([...notches]).toEqual([[1, { left: 663, width: 185, height: 32 }]]);
    expect(parseNotches("not json").size).toBe(0);
    expect(parseNotches(JSON.stringify([{ id: 3, width: null }])).size).toBe(0);
  });

  it("centres the window on the housing, closed and open", () => {
    const notch = { left: 663, width: 186, height: 32 };
    expect(notchBounds({ x: 100, y: 0 }, notch, { open: false, height: 32 })).toEqual({
      x: 690,
      y: 0,
      width: 332,
      height: 32,
    });
    expect(notchBounds({ x: 0, y: 0 }, notch, { open: true, height: 250 })).toEqual({
      x: 497,
      y: 0,
      width: 518,
      height: 251,
    });
  });

  it("does not repeat beside the app what the app already shows", () => {
    expect(offered(activity, false)?.id).toBe("a:0");
    expect(offered({ ...activity, shown: "a:0" }, true)).toBeUndefined();
    expect(offered({ ...activity, quiet: true }, true)).toBeUndefined();
    expect(offered(activity, true)?.id).toBe("a:0");
  });

  it("lists the requests and the work, and each row opens its own", () => {
    const opened: string[] = [];
    const items = activityMenu(
      activity,
      (target) => opened.push(target),
      () => undefined,
    );
    for (const item of items) item.click?.(undefined as never, undefined, undefined as never);
    expect(opened).toEqual(["request:a:0", "all", "job:run-1"]);
  });

  const notch = { left: 663, width: 186, height: 32 };
  const actions = (page: string) =>
    [...page.matchAll(/href="([^"]+)"/g)].map((match) => actionOf(match[1] ?? ""));

  it("shows names as text, never as markup, and offers no approval", () => {
    const page = notchPage(activity, notch, {
      open: true,
      request: activity.requests[0],
      focused: null,
    });
    expect(page).not.toContain('<a href="x">');
    expect(page).toContain("default-src 'none'");
    expect(actions(page)).toEqual(["collapse", "collapse", "collapse", "request:a:0"]);
    expect(actions(panelPage(activity, null))).toEqual([
      "collapse",
      "request:a:0",
      "all",
      "job:run-1",
      "app",
      "quit",
    ]);
    expect(actionOf("https://example.com/request:a")).toBeNull();
  });

  it("keeps a way to every request when the one waiting has no card", () => {
    const takeover = { ...activity, requests: [], working: [] };
    const page = notchPage(takeover, notch, { open: true, request: undefined, focused: "all" });
    expect(actions(page)).toEqual(["collapse", "all"]);
    expect(page).toMatch(/href="[^"]+\/all" autofocus/);
  });
});
