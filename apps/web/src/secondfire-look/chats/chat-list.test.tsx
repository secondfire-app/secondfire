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
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);

const quotes = bot("quotes", "Quotes", { pinned: true, preview: "Send quote 14?" });
const agenda = bot("agenda", "Agenda", { preview: "Moved the visit", unread: true });
const site = bot("site", "Site");
const company = [quotes, agenda, site];

const key = (name: string, values: KeyboardEventInit = {}) =>
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...values }),
  );
const toggle = () => key("b", { code: "KeyB", ctrlKey: true });
const rows = () =>
  [...document.querySelectorAll("[data-chat-row] b")].map((name) => name.textContent);
const chatReads = (requests: string[]) => requests.filter((path) => /^threads\b/.test(path));

function type(value: string) {
  const input = document.querySelector<HTMLInputElement>(".look-chats-search")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("lies over Home without opening a chat, and Escape gives the keyboard back", async () => {
  const server = standInServer({ bots: company, cards: [card(site, "Publish the photos")] });
  const address = await openApp("/app");
  await part("look-bar");
  await vi.waitFor(() => expect(server.requests).toContain("spaces/list"));
  const button = document.querySelector<HTMLElement>('.look-bar [aria-label="Chat"]')!;
  button.focus();
  button.click();
  await part("look-chats");
  await shows("Pinned", "Latest", "Send quote 14?");
  expect(rows()).toEqual(["Quotes", "Agenda", "Site"]);
  await vi.waitFor(() => expect(document.activeElement?.textContent).toContain("Quotes"));
  key("ArrowDown");
  expect(document.activeElement?.textContent).toContain("Agenda");
  press("Needs you");
  await vi.waitFor(() => expect(rows()).toEqual(["Site"]));
  press("Needs you");
  expect(address()).toBe("/app");
  expect(chatReads(server.requests)).toEqual([]);
  key("Escape");
  await vi.waitFor(() => expect(shown("look-chats")).toBeNull());
  expect(document.activeElement).toBe(button);
}, 20_000);

it("keeps the search while closed, and Enter opens the first chat found", async () => {
  standInServer({ bots: company });
  const address = await openApp("/app");
  await part("look-bar");
  toggle();
  await part("look-chats");
  await shows("Moved the visit");
  press("Search chats");
  await vi.waitFor(() => expect(document.querySelector(".look-chats-search")).not.toBeNull());
  type("age");
  await vi.waitFor(() => expect(rows()).toEqual(["Agenda"]));
  toggle();
  await vi.waitFor(() => expect(shown("look-chats")).toBeNull());
  toggle();
  await vi.waitFor(() => expect(rows()).toEqual(["Agenda"]));
  document.querySelector<HTMLInputElement>(".look-chats-search")!.focus();
  key("Enter");
  await vi.waitFor(() => expect(address()).toBe("/app/agenda"));
  expect(shown("look-chats")).toBeNull();
}, 20_000);

it("stays beside every page once pinned, after a reload too", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(width >= 1180px)",
    addEventListener() {},
    removeEventListener() {},
  }));
  standInServer({ bots: company });
  await openApp("/app");
  await part("look-bar");
  toggle();
  await part("look-chats");
  press("Keep the list open");
  await vi.waitFor(() => expect(shown("look-chats")?.dataset.docked).toBe("true"));
  const address = await openApp("/app/artifacts");
  await part("look-chats");
  await shows("Send quote 14?");
  document.querySelector<HTMLElement>('[data-chat-row="bot:site"]')!.click();
  await vi.waitFor(() => expect(address()).toBe("/app/site"));
  await part("shell-root");
  expect(shown("look-chats")?.dataset.docked).toBe("true");
  expect(shown("bots-sidebar")).toBeNull();
}, 20_000);

it("leaves the chats' own sidebar in the look of today", async () => {
  startWindow("current");
  standInServer({ bots: company });
  await openApp("/app/quotes");
  await part("bots-sidebar");
  expect(shown("look-chats")).toBeNull();
}, 20_000);
