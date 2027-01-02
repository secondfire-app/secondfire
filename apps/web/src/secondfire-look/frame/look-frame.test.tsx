// @vitest-environment jsdom
import type { Messages } from "@lingui/core";
import type { SpaceNavigation } from "@secondfire/contracts";
import { localTimezone } from "@secondfire/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bot,
  card,
  endWindow,
  openApp,
  part,
  press,
  SPACE,
  shown,
  shows,
  standInServer,
  startWindow,
  text,
  USER,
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
  expect((await part("home-list-requests")).textContent).toContain("Send quote 14");
  expect(document.querySelector(".look-top .look-waiting")).toBeNull();
}, 15_000);

it("says below any page that the credits are over, until the person closes it", async () => {
  standInServer({ bots: company, billing: { funding: "credits", balanceUsd: 0 } });
  const address = await openApp("/app/artifacts");
  await part("look-credits-notice");
  press("Add credits");
  await vi.waitFor(() => expect(address()).toBe("/app/artifacts?settings=billing"));
  await openApp("/app/artifacts");
  await part("look-credits-notice");
  press("Dismiss notice");
  await vi.waitFor(() => expect(shown("look-credits-notice")).toBeNull());
  press("Home");
  await shows("Out of credits");
  expect(shown("look-credits-notice")).toBeNull();
}, 15_000);

it("leaves it to the message box while a chat is open", async () => {
  const server = standInServer({
    bots: company,
    billing: { funding: "credits", balanceUsd: 0 },
  });
  await openApp("/app/quotes");
  await part("look-bar");
  await vi.waitFor(() => expect(server.requests).toContain("billing/status"));
  press("Home");
  await part("look-credits-notice");
  // «Chat» brings the list; the chat opens from its row.
  press("Chat");
  await part("look-chats");
  await shows("Agenda");
  press("Quotes");
  await part("shell-root");
  expect(shown("look-credits-notice")).toBeNull();
}, 15_000);

it("settles the language and the time zone of the account without opening a chat", async () => {
  const server = standInServer({
    bots: company,
    account: { timezone: "Pacific/Kiritimati", locale: "it" },
  });
  const saved: object[] = [];
  server.answers["preferences/update"] = (input) => {
    saved.push(input);
    return { ...(server.answers.me?.({}) as object), ...input };
  };
  await openApp("/app");
  await part("timezone-prompt");
  press("Switch");
  await vi.waitFor(() => expect(shown("timezone-prompt")).toBeNull());
  expect(saved).toEqual([{ locale: "en" }, { timezone: localTimezone() }]);
}, 15_000);

it("does not ask again what was just answered in a chat", async () => {
  const server = standInServer({ bots: company, account: { timezone: "Pacific/Kiritimati" } });
  server.answers["preferences/update"] = (input) => ({
    ...(server.answers.me?.({}) as object),
    ...input,
  });
  await openApp("/app/quotes");
  await part("timezone-prompt");
  press("Switch");
  await vi.waitFor(() => expect(shown("timezone-prompt")).toBeNull());
  server.answers.me = () => new Promise(() => {});
  press("Home");
  await part("look-home");
  expect(shown("timezone-prompt")).toBeNull();
}, 15_000);

it("lists the news of the install under More when there is some", async () => {
  standInServer({ bots: company, news: true });
  await openApp("/app");
  await shows("More");
  press("More");
  await shows("Guide", "What changed");
}, 15_000);

it("translates only the signup name, preserving renamed and manually named Spaces", async () => {
  const server = standInServer({ bots: company, otherSpace: "Personal" });
  const roster = server.answers["spaces/list"]!({}) as SpaceNavigation;
  roster.current.name = "Personal";
  server.answers["spaces/list"] = () => roster;
  server.answers["organizations/list"] = () => ({
    activeOrganizationId: SPACE,
    organizations: [{ id: SPACE, name: "Personal", fromSignup: true, spaceIds: [SPACE] }],
  });
  await openApp("/app");
  const menu = await part("look-space-menu");
  const { i18n } = await import("@lingui/core");
  const { messages } = await import("@secondfire/i18n/locales/it/messages.po");
  i18n.loadAndActivate({ locale: "it", messages: messages as Messages });
  await vi.waitFor(() => expect(menu.textContent).toBe("Personale"));
  const beforeMenu = server.requests.length;
  menu.click();
  await vi.waitFor(() => {
    const names = document.querySelectorAll('[role="menuitemradio"] b');
    expect(Array.from(names, (node) => node.textContent)).toEqual(["Personale", "Personal"]);
  });
  expect(server.requests.slice(beforeMenu)).not.toContain("organizations/list");
  roster.current.name = "My studio";
  await openApp("/app");
  const renamed = await part("look-space-menu");
  const next = await import("@lingui/core");
  next.i18n.loadAndActivate({ locale: "it", messages: messages as Messages });
  await vi.waitFor(() => expect(renamed.textContent).toBe("PersonaleMy studio"));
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

it("opens the Space automation list and computer choices without opening a chat or a screen", async () => {
  const server = standInServer({ bots: company });
  const address = await openApp("/app");
  await part("look-bar");
  press("Automations");
  const auto = await part("home-list-automations");
  expect(auto.querySelector("a")?.getAttribute("href")).toBe("/app/quotes?automations=quotes");
  expect(address()).toBe("/app?automations");
  press("Close");
  await vi.waitFor(() => expect(address()).toBe("/app"));
  press("Bot computers");
  const computers = await part("home-list-computers");
  expect(computers.querySelector("a")?.getAttribute("href")).toBe("/app/quotes?computers=quotes");
  expect(server.requests.some((path) => /^(bootstrap|threads|computer)\b/.test(path))).toBe(false);
}, 15_000);

it("remembers a pin for this person and Space only, and can restore automatic growth", async () => {
  standInServer({
    bots: [quotes],
    firstDay: true,
    labsAvailable: ["mail", "calendar", "dashboard"],
  });
  await openApp("/app");
  const bar = await part("look-bar");
  const { barPreference } = await import("./bar-preferences");
  await shows("Mail");
  press("More");
  await vi.waitFor(() => press("Keep Bot computers in the bar"));
  await vi.waitFor(() => expect(bar.querySelector('a[href="/app?computers"]')).not.toBeNull());
  expect(barPreference(USER, SPACE).get().chosen).toEqual([
    "home",
    "chat",
    "automations",
    "mail",
    "computer",
  ]);
  expect(barPreference(USER, "elsewhere").get().chosen).toBeUndefined();
  expect(barPreference("another-person", SPACE).get().chosen).toBeUndefined();
  press("More");
  await vi.waitFor(() => press("Choose sections for the bar"));
  await vi.waitFor(() => press("As before"));
  await vi.waitFor(() => expect(bar.querySelector('a[href="/app?computers"]')).toBeNull());
  expect(barPreference(USER, SPACE).get().chosen).toBeUndefined();
}, 15_000);
