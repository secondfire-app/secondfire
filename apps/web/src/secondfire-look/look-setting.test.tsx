// @vitest-environment jsdom
import { flameArt, portraitValue } from "@secondfire/core";
import { afterEach, expect, it, vi } from "vitest";
import { rememberLastChat } from "../lib/spaces/last-chat";
import {
  bot,
  endWindow,
  openApp,
  part,
  press,
  SPACE,
  shown,
  shows,
  standInServer,
  startWindow,
} from "./look.test-support";

afterEach(endWindow);

const company = ["Quotes", "Agenda", "Site"].map((name) => bot(name.toLowerCase(), name));

it("changes look from settings in place, and leaves the open chat as it was", async () => {
  startWindow("current");
  const server = standInServer({ bots: company });
  const address = await openApp("/app/quotes?settings=general");
  (await part("new-look-switch")).click();
  const chat = shown("shell-root");
  await part("look-bar");
  const quotes = company[0]!;
  const { body } = flameArt(portraitValue(quotes), quotes.id, 32);
  await vi.waitFor(() =>
    expect(chat?.querySelector(`.look-portrait path[d="${body}"]`)).toBeTruthy(),
  );
  (await part("new-look-switch")).click();
  await vi.waitFor(() => expect(shown("look-bar")).toBeNull());
  expect(document.documentElement.dataset.look).toBeUndefined();
  expect(document.querySelector(".look-portrait")).toBeNull();
  // The same chat, never drawn or read again: a draft, a call and the place in it are all kept.
  expect(shown("shell-root")).toBe(chat);
  expect(server.requests.filter((path) => path === "bootstrap")).toHaveLength(1);
  expect(address()).toBe("/app/quotes?settings=general");
}, 15_000);

it("goes from Home back to the chat left last, with settings still open", async () => {
  startWindow();
  standInServer({ bots: company });
  rememberLastChat(SPACE, { botId: "site" });
  const address = await openApp("/app?settings=general");
  await part("look-home");
  (await part("new-look-switch")).click();
  await part("shell-root");
  expect(shown("look-home")).toBeNull();
  await part("new-look-switch");
  expect(address()).toBe("/app/site?settings=general");
}, 15_000);

it("keeps an open call over Home and through both changes of look", async () => {
  startWindow("current");
  const server = standInServer({ bots: company });
  await openApp("/app/quotes?settings=general");
  await part("shell-root");
  // This test page has no sound.
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue();
  const { startCall } = await import("../lib/calls/call-session");
  startCall({ botId: "quotes", botName: "Quotes" });
  await part("call-view");
  (await part("new-look-switch")).click();
  await part("look-bar");
  press("Home");
  await part("look-home");
  await part("call-view");
  press("Settings");
  (await part("new-look-switch")).click();
  await part("shell-root");
  const ended = () => server.requests.filter((path) => path === "threads/endCall");
  expect(ended()).toHaveLength(0);
  await part("call-view");
  press("Hang up");
  await vi.waitFor(() => expect(ended()).toHaveLength(1));
}, 15_000);

it("offers the way back to the current look when the new one breaks", async () => {
  startWindow();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const server = standInServer({ bots: company });
  // An answer no page expects.
  server.answers["spaces/list"] = () => ({ current: null, spaces: [], firstBotDue: false });
  await openApp("/app");
  await shows("Could not load the new look");
  press("Back to the current look");
  await vi.waitFor(() => expect(server.requests).toContain("bootstrap"));
  expect(shown("look-bar")).toBeNull();
}, 15_000);
