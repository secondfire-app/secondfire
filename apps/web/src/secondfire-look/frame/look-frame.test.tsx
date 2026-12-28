// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bot,
  card,
  endWindow,
  openApp,
  part,
  press,
  shown,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);

const quotes = bot("quotes", "Quotes");
const company = [quotes, bot("agenda", "Agenda"), bot("site", "Site")];

const pressSearch = () => press("Search or write to a bot");
const pressShortcut = () =>
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true }),
  );

it.each([
  ["its place in the bar", pressSearch],
  ["the keyboard", pressShortcut],
])(
  "opens search from %s over a page that is not a chat, and opens no chat",
  async (_, open) => {
    const server = standInServer({ bots: company });
    const address = await openApp("/app/artifacts");
    await part("look-bar");
    await vi.waitFor(() => expect(server.requests).toContain("spaces/list"));
    const before = server.requests.length;
    open();
    await part("command-palette");
    await shows("Agenda");
    expect(
      server.requests.slice(before).filter((path) => /^(bootstrap|threads)\b/.test(path)),
    ).toEqual([]);
    expect(address()).toBe("/app/artifacts");
  },
  15_000,
);

it("opens the chats' own search while one is on screen", async () => {
  standInServer({ bots: company });
  await openApp("/app/quotes");
  await part("shell-root");
  await part("look-bar");
  pressSearch();
  await part("command-palette");
}, 15_000);

it("tells who waits on the pages where Home is not on screen", async () => {
  standInServer({ bots: company, cards: [card(quotes, "Send quote 14")] });
  await openApp("/app/artifacts");
  await shows("Needs you1 request");
  press("Needs you1");
  await part("dashboard-page");
  expect(text()).not.toContain("Needs you1");
}, 15_000);

it("lists the news of the install under More when there is some", async () => {
  standInServer({ bots: company, news: true });
  await openApp("/app");
  await shows("More");
  press("More");
  await shows("Guide", "What changed");
}, 15_000);

it("takes away all of a Space as soon as another one is chosen", async () => {
  standInServer({
    bots: company,
    cards: [card(quotes, "Send quote 14")],
    otherSpace: "Shop",
  });
  await openApp("/app");
  await shows("Send quote 14");
  (await part("look-space-menu")).click();
  await vi.waitFor(() => press("Shop"));
  await vi.waitFor(() => expect(text()).not.toMatch(/Send quote 14|waits for you/));
  expect(shown("look-home")).not.toBeNull();
  expect(shown("look-space-menu")?.textContent).toContain("Shop");
}, 15_000);
