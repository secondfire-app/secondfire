import { afterEach, expect, it } from "vitest";
import { windowChromeKind } from "../lib/platform/desktop";
import { maximumBotsSidebarWidth } from "../lib/preferences/bots-sidebar-pref";
import { frameWidth, setNewLookShown } from "./look-shown";

afterEach(() => setNewLookShown(false));

it("leaves the chats the width that the frame does not take", () => {
  const before = maximumBotsSidebarWidth(780);
  setNewLookShown(true);
  expect(maximumBotsSidebarWidth(780)).toBe(before - frameWidth());
  expect(frameWidth()).toBeGreaterThan(0);
});

it("moves the window's own controls from the pages to the frame", () => {
  const mac = { platform: "darwin" } as Parameters<typeof windowChromeKind>[0];
  expect(windowChromeKind(mac)).toBe("darwin");
  setNewLookShown(true);
  expect([windowChromeKind(mac), windowChromeKind(mac, false)]).toEqual(["none", "darwin"]);
});
