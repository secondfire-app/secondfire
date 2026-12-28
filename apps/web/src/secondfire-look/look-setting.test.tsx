// @vitest-environment jsdom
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
  (await part("new-look-switch")).click();
  await vi.waitFor(() => expect(shown("look-bar")).toBeNull());
  expect(document.documentElement.dataset.look).toBeUndefined();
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
