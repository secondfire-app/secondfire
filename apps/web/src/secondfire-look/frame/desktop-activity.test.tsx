// @vitest-environment jsdom
import type { DesktopActivity } from "@secondfire/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bot, card, endWindow, openApp, standInServer, startWindow } from "../look.test-support";

const desktop = vi.hoisted(() => ({ bridge: undefined as object | undefined }));
vi.mock("../../lib/platform/desktop", async (actual) => ({
  ...(await actual<object>()),
  desktopBridge: () => desktop.bridge,
}));
// jsdom never loads an image, so no avatar would ever be drawn.
vi.mock("../../lib/platform/notification-icon.js", () => ({ trayIcon: async () => undefined }));

const quotes = bot("quotes", "Quotes");
let sent: (DesktopActivity | null)[];
let follow: (target: string) => void;
let unlocked: () => void;

beforeEach(() => {
  startWindow();
  sent = [];
  desktop.bridge = {
    platform: "darwin",
    activity: {
      set: async (activity: DesktopActivity | null) => {
        sent.push(activity);
      },
      onOpen: (listener: (target: string) => void) => {
        follow = listener;
        return () => {};
      },
      onRead: (listener: () => void) => {
        unlocked = listener;
        return () => {};
      },
    },
  };
});
afterEach(() => {
  endWindow();
  desktop.bridge = undefined;
});

it("tells the Mac app what waits, and opens what it asks for without loading the page again", async () => {
  standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
  const address = await openApp("/app/artifacts");
  await vi.waitFor(() => expect(sent.at(-1)?.waiting).toBe(1), { timeout: 10_000 });
  // The frame is what reports, so it is on the page by now.
  expect(document.querySelector(".look-bar")).not.toBeNull();
  const activity = sent.at(-1);
  expect(activity?.requests).toMatchObject([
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
  await vi.waitFor(() => expect(sent.at(-1)?.waiting).toBe(1), { timeout: 10_000 });
  expect(sent.at(-1)?.requests[0]?.title).toBe(`${"A".repeat(198)}\u2026`);
  const before = sent.length;
  unlocked();
  expect(sent[before]).toBeNull();
  await vi.waitFor(() => expect(sent.at(-1)?.waiting).toBe(1), { timeout: 10_000 });
}, 20_000);
