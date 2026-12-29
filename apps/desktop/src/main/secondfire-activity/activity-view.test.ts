import type { DesktopActivity } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import { actionOf, activityMenu, notchBounds, notchPage, parseNotches } from "./activity-view.js";

const activity: DesktopActivity = {
  labels: {
    needsYou: "Needs you",
    all: "All requests (1)",
    working: "Working now",
    open: "Open",
    notNow: "Not now",
    close: "Close",
    showInNotch: "Show activity in the notch",
  },
  waiting: 1,
  requests: [{ id: "a:0", title: '<a href="x">Send</a>', detail: "Quote", from: "Office" }],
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
    expect(notchBounds({ x: 100, y: 0 }, notch)).toEqual({ x: 699, y: 0, width: 314, height: 32 });
    expect(notchBounds({ x: 0, y: 0 }, notch, 200)).toEqual({
      x: 516,
      y: 0,
      width: 480,
      height: 200,
    });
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

  it("shows names as text, never as markup, and offers no approval", () => {
    const page = notchPage(activity, { left: 663, width: 186, height: 32 }, true);
    expect(page).not.toContain('<a href="x">');
    expect(page).toContain("default-src 'none'");
    const links = [...page.matchAll(/href="([^"]+)"/g)].map((match) => actionOf(match[1] ?? ""));
    expect(links).toEqual(["collapse", "collapse", "collapse", "request:a:0"]);
    expect(actionOf("https://example.com/request:a")).toBeNull();
  });
});
