// @vitest-environment jsdom
import type { Space } from "@secondfire/contracts";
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

const button = (name: string) => document.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;

it("keeps pinned documents with no pinned chat, and holds the page behind it out of reach", async () => {
  standInServer({ bots: [agenda, site] });
  await openApp("/app");
  await part("look-bar");
  toggle();
  const list = await part("look-chats");
  await shows("Moved the visit");
  expect(list.querySelector(".look-chats-pins")).not.toBeNull();
  expect(document.querySelector<HTMLElement>(".look-sheet")?.inert).toBe(true);
  expect(list.querySelector('[data-chat-row="bot:agenda"] .sr-only')?.textContent).toContain(
    "Unread",
  );
  button("Search chats").click();
  await vi.waitFor(() =>
    expect(document.activeElement).toBe(document.querySelector(".look-chats-search")),
  );
  toggle();
  await vi.waitFor(() => expect(shown("look-chats")).toBeNull());
  expect(document.querySelector<HTMLElement>(".look-sheet")?.inert).toBe(false);
}, 20_000);

it("comes back to the row left behind without scrolling to it", async () => {
  standInServer({ bots: company });
  await openApp("/app");
  await part("look-bar");
  toggle();
  await part("look-chats");
  await vi.waitFor(() => expect(document.activeElement?.textContent).toContain("Quotes"));
  key("ArrowDown");
  toggle();
  await vi.waitFor(() => expect(shown("look-chats")).toBeNull());
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  toggle();
  await part("look-chats");
  await vi.waitFor(() => expect(document.activeElement?.textContent).toContain("Agenda"));
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  focus.mockRestore();
}, 20_000);

it("opens activity from More in the list, without opening a chat", async () => {
  standInServer({ bots: company });
  const address = await openApp("/app");
  await part("look-bar");
  press("More");
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  press("Activity");
  await part("look-chats");
  await vi.waitFor(() => expect(button("Back to chats")).not.toBeNull());
  expect(address()).toBe("/app");
}, 20_000);

it("keeps the whole account menu at the avatar beside the page", async () => {
  standInServer({ bots: company });
  await openApp("/app");
  await part("look-bar");
  const avatar = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>('.look-bar [aria-label$="your account"]');
    expect(found).not.toBeNull();
    return found!;
  });
  avatar.click();
  await shows("Settings", "Log out");
}, 20_000);

it("gives the keyboard back to a control of the page once the page can take it", async () => {
  standInServer({ bots: company, cards: [card(site, "Publish the photos")] });
  await openApp("/app");
  await part("look-bar");
  const sheet = document.querySelector<HTMLElement>(".look-sheet")!;
  const control = await vi.waitFor(() => {
    const found = sheet.querySelector<HTMLElement>("button, a[href]");
    expect(found).not.toBeNull();
    return found!;
  });
  control.focus();
  toggle();
  await part("look-chats");
  await vi.waitFor(() => expect(sheet.inert).toBe(true));
  // jsdom lets an inert page take focus, so note whether it was one when asked.
  const askedWhileInert: boolean[] = [];
  const focus = control.focus.bind(control);
  control.focus = (options) => {
    askedWhileInert.push(sheet.inert);
    focus(options);
  };
  key("Escape");
  await vi.waitFor(() => expect(document.activeElement).toBe(control));
  expect(askedWhileInert).toEqual([false]);
}, 20_000);

it("is scrolled where it was after a look at the activity", async () => {
  const tops = new WeakMap<Element, number>();
  const spy = vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (
    this: Element,
  ) {
    return tops.get(this) ?? 0;
  });
  const write = vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (
    this: Element,
    top: number,
  ) {
    tops.set(this, top);
  });
  standInServer({ bots: company });
  await openApp("/app");
  await part("look-bar");
  toggle();
  const list = await part("look-chats");
  await shows("Moved the visit");
  const scroller = () => list.querySelector<HTMLElement>(".look-chats-list")!;
  scroller().scrollTop = 500;
  scroller().dispatchEvent(new Event("scroll", { bubbles: true }));
  press("More");
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  press("Activity");
  await vi.waitFor(() => expect(button("Back to chats")).not.toBeNull());
  button("Back to chats").click();
  await vi.waitFor(() => expect(scroller()).not.toBeNull());
  expect(scroller().scrollTop).toBe(500);
  spy.mockRestore();
  write.mockRestore();
}, 20_000);

const RLO = "\u202E";
it.each([
  ["a name", ".look-chat-words > b", `Pay${RLO}roll`],
  ["a preview", '[data-chat-row="bot:marked"] .look-chat-words > span', `Send${RLO}file`],
  ["a Space", ".look-chat-space", `North${RLO}ern`],
  ["a section", ".look-chats-list h3", `Sup${RLO}pliers`],
])(
  "shows the characters that reverse text in %s as codes",
  async (what, place, stored) => {
    const marked = bot("marked", what === "a name" ? stored : "Payroll", {
      preview: what === "a preview" ? stored : "",
      sectionId: what === "a section" ? "section" : null,
    });
    const server = standInServer({
      bots: what === "a Space" ? [site] : [marked],
      otherSpace: "Other",
    });
    const read = server.answers["spaces/list"]!({}) as { current: Space; spaces: Space[] };
    const [office, other] = read.spaces as [Space, Space];
    const current = {
      ...office,
      botSections: what === "a section" ? [{ id: "section", name: stored }] : [],
    } as Space;
    const spaces = [
      current,
      what === "a Space"
        ? { ...other, name: stored, bots: [{ ...marked, spaceId: other.id }] }
        : other,
    ];
    server.answers["spaces/list"] = () => ({ ...read, current, spaces });
    await openApp("/app");
    await part("look-bar");
    toggle();
    const list = await part("look-chats");
    const texts = () => [...list.querySelectorAll(place)].map((element) => element.textContent);
    await vi.waitFor(() => expect(texts()).toContain(stored.replace(RLO, "\\u{202e}")));
    expect(list.textContent).not.toContain(RLO);
  },
  20_000,
);

it("searches a name as it is stored, not by the code it shows", async () => {
  standInServer({ bots: [bot("marked", `Pay${RLO}roll`), site] });
  await openApp("/app");
  await part("look-bar");
  toggle();
  await part("look-chats");
  await shows("Site");
  press("Search chats");
  await vi.waitFor(() => expect(document.querySelector(".look-chats-search")).not.toBeNull());
  type(`y${RLO}r`);
  await vi.waitFor(() => expect(rows()).toEqual(["Pay\\u{202e}roll"]));
  type("202e");
  await vi.waitFor(() => expect(rows()).toEqual([]));
}, 20_000);

it("leaves the chats' own sidebar in the look of today", async () => {
  startWindow("current");
  standInServer({ bots: company });
  await openApp("/app/quotes");
  await part("bots-sidebar");
  expect(shown("look-chats")).toBeNull();
}, 20_000);
