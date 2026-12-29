// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bot,
  card,
  endWindow,
  openApp,
  part,
  press,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);

const stopped = Array.from({ length: 30 }, (_, index) =>
  bot(`desk-${index}`, `Desk ${index}`, {
    threadStatus: "waiting_takeover",
    conversationMode: "shared",
  }),
);
const takeovers = stopped.map(({ id, threadId }) => ({ botId: id, threadId, groupId: null }));
const quote = card(stopped[0]!, "Send quote 14");

it.each([false, true])(
  "lists every computer request with its chat and keeps cards separate (mixed %s)",
  async (mixed) => {
    const bots = stopped.map((item) => ({ ...item, conversationMode: "private" as const }));
    const items = mixed ? [quote] : [];
    const server = standInServer({ bots });
    server.answers["dashboard/list"] = () => ({
      items,
      bots: [],
      pendingCount: items.length,
      home: { takeovers },
    });
    const path = await openApp("/app");
    await shows("Desk 1");
    const more = await vi.waitFor(() => {
      const button = document.querySelector<HTMLElement>(".look-more");
      expect(button).toBeTruthy();
      return button!;
    });
    more.click();
    const list = await part("home-list-requests");
    expect(path()).toBe("/app");
    expect(list.querySelectorAll("li")).toHaveLength(30 + items.length);
    const links = [...list.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    expect(links).toContain("/app/desk-29");
    if (mixed) expect(links).toContain("/app/dashboard?card=message-desk-0%3A0");
    expect(server.requests).not.toContain("threads/markRead");
  },
  15_000,
);

it("takes the authorized computer requests in one read even with thirty shared chats", async () => {
  const server = standInServer({ bots: stopped });
  server.answers["dashboard/list"] = () => ({
    items: [],
    pendingCount: 0,
    bots: [],
    home: { takeovers: takeovers.slice(0, 2) },
  });
  server.answers["threads/get"] = () => {
    throw new Error("unavailable");
  };
  await openApp("/app");
  await shows("2 wait for you", "Desk 0", "Desk 1");
  expect(server.requests.filter((path) => path === "dashboard/list")).toHaveLength(1);
  expect(server.requests).not.toContain("threads/get");
}, 15_000);

it.each([0, 1])(
  "withholds even a positive count on an incomplete reply and offers to read again (%i known)",
  async (count) => {
    const server = standInServer({ bots: stopped.slice(0, 3) });
    const items = Array.from({ length: 50 }, (_, index) => ({
      ...quote,
      id: `card-${index}`,
      canAnswer: index < count,
    }));
    server.answers["dashboard/list"] = () => ({ items, pendingCount: 51, bots: [] });
    await openApp("/app");
    await shows("Not up to date");
    expect(text()).not.toMatch(/Nothing waits|Nothing to confirm|\d\+? waits? for you/);
    server.answers["dashboard/list"] = () => ({
      items: [quote],
      pendingCount: 1,
      bots: [],
      home: { takeovers: [] },
    });
    press("Retry");
    await shows("Send quote 14", "1 waits for you");
  },
  15_000,
);
