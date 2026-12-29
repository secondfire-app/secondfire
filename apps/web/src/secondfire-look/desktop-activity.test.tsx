// @vitest-environment jsdom
import type { DesktopActivity } from "@secondfire/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bot, card, endWindow, openApp, standInServer, startWindow } from "./look.test-support";

// jsdom never loads an image, so no avatar would ever be drawn.
vi.mock("../lib/platform/notification-icon.js", () => ({ trayIcon: async () => undefined }));

const quotes = bot("quotes", "Quotes");
let sent: (DesktopActivity | null)[];
let follow: (target: string) => void;

beforeEach(() => {
  startWindow();
  sent = [];
  window.rakazoDesktop = {
    platform: "darwin",
    activity: {
      set: async (activity: DesktopActivity | null) => {
        sent.push(activity);
      },
      onOpen: (listener: (target: string) => void) => {
        follow = listener;
        return () => {};
      },
      onRead: () => () => {},
    },
  } as unknown as typeof window.rakazoDesktop;
});
afterEach(() => {
  endWindow();
  delete window.rakazoDesktop;
});

it("tells the Mac app what waits, and opens what it asks for without loading the page again", async () => {
  standInServer({ bots: [quotes], cards: [card(quotes, "Send the quote")] });
  const address = await openApp("/app/artifacts");
  await vi.waitFor(() => expect(sent.at(-1)?.waiting).toBe(1), { timeout: 10_000 });
  const activity = sent.at(-1);
  expect(activity?.requests).toMatchObject([
    { id: "message-quotes:0", title: "Send the quote", from: "From the Office Space" },
  ]);
  follow("request:unknown");
  expect(address()).toBe("/app/artifacts");
  follow("request:message-quotes:0");
  await vi.waitFor(() => expect(address()).toContain("card=message-quotes%3A0"));
}, 20_000);
