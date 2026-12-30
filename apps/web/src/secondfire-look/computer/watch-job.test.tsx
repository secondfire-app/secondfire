// @vitest-environment jsdom
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  at,
  bot,
  endWindow,
  openApp,
  press,
  run,
  shows,
  standInServer,
  startWindow,
} from "../look.test-support";

beforeEach(() => {
  startWindow();
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1300);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(200);
});
afterEach(endWindow);

const shop = bot("shop", "Shop");
const frame = () => document.querySelector<HTMLIFrameElement>(".look-computers iframe");
const active = {
  ...run(shop, "running", "Orders hinges"),
  home: { startedAt: at(14), computer: true },
};
const on = {
  botId: shop.id,
  state: "running",
  screenAvailable: true,
  busyBotName: "Shop",
  controlHolder: "bot",
};
const link = (policy = "view", delay = 60_000) => ({
  url: `/novnc/session/${policy}/${Date.now() + delay}.sample/view?view_only=true`,
});
async function open() {
  const server = standInServer({
    bots: [shop, bot("prices", "Prices"), bot("quotes", "Quotes")],
    active: [active],
  });
  const requests: unknown[] = [];
  server.answers["computer/status"] = () => on;
  server.answers["computer/screenUrl"] = (input) => {
    requests.push(input);
    return link();
  };
  await openApp("/app");
  await shows("At the computer", "Orders hinges");
  return { ...server, offers: requests };
}

it("opens only on request, never taking control, and closes on escape or a change of access", async () => {
  const server = await open();
  expect(server.requests.filter((path) => path.startsWith("computer/"))).toEqual([]);
  press("Watch Shop");
  await vi.waitFor(() => expect(frame()).not.toBeNull());
  expect(server.offers).toEqual([{ botId: "shop", preview: true, viewOnly: true }]);
  expect(frame()?.getAttribute("sandbox")).toBe("allow-scripts allow-pointer-lock");
  expect(frame()?.tabIndex).toBe(-1);
  expect(frame()?.hasAttribute("inert")).toBe(true);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  await vi.waitFor(() => expect(frame()).toBeNull());
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Watch Shop at the computer");
  press("Watch Shop");
  await vi.waitFor(() => expect(frame()).not.toBeNull());
  server.signal({ type: "capabilities" });
  await vi.waitFor(() => expect(frame()).toBeNull());
  expect(server.requests.filter((path) => path.startsWith("computer/"))).toEqual([
    "computer/status",
    "computer/screenUrl",
    "computer/status",
    "computer/screenUrl",
  ]);
}, 15_000);

it("does not start a screen for a stopped computer or another person's turn", async () => {
  const server = await open();
  for (const status of [
    { ...on, state: "stopped" },
    { ...on, state: "booting" },
    { ...on, controlledByOther: true },
    { ...on, takeoverRequested: true },
    { ...on, screenAvailable: false },
    { ...on, busyBotName: null },
  ]) {
    server.answers["computer/status"] = () => status;
    press("Watch Shop");
    await shows("Screen unavailable");
    expect(frame()).toBeNull();
    press("Stop watching");
    await shows("Orders hinges");
  }
  expect(server.offers).toEqual([]);
}, 15_000);

it("does not keep a late reply, an interactive screen or an expired link", async () => {
  const server = await open();
  const pending = deferred<ReturnType<typeof link>>();
  server.answers["computer/screenUrl"] = () => pending.promise;
  press("Watch Shop");
  await vi.waitFor(() => expect(server.requests).toContain("computer/screenUrl"));
  press("Stop watching");
  pending.resolve(link());
  await shows("Orders hinges");
  expect(frame()).toBeNull();
  for (const result of [
    link("control"),
    link("view", -1),
    { url: null },
    { url: "/app" },
    { url: `https://other.example.test/folder${link().url}` },
    { ...link(), singleUseSignIn: true },
    { ...link(), key: "sample" },
  ]) {
    server.answers["computer/screenUrl"] = () => result;
    press("Watch Shop");
    await shows("Screen unavailable");
    expect(frame()).toBeNull();
    press("Stop watching");
    await shows("Orders hinges");
  }
  server.answers["computer/screenUrl"] = () => link("view", 4_000);
  press("Watch Shop");
  await vi.waitFor(() => expect(frame()).not.toBeNull());
  await vi.advanceTimersByTimeAsync(4_001);
  await shows("Screen unavailable");
  expect(frame()).toBeNull();
}, 15_000);

it("removes the live view when hidden and ignores messages from another frame", async () => {
  await open();
  press("Watch Shop");
  await vi.waitFor(() => expect(frame()).not.toBeNull());
  const message = (source: Window) =>
    window.dispatchEvent(
      new MessageEvent("message", { source, data: { rakazoScreen: "disconnected" } }),
    );
  message(window);
  await vi.advanceTimersByTimeAsync(20);
  expect(frame()).not.toBeNull();
  message(frame()!.contentWindow!);
  await shows("Screen unavailable");
  press("Stop watching");
  await shows("Orders hinges");
  press("Watch Shop");
  await vi.waitFor(() => expect(frame()).not.toBeNull());
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(frame()).toBeNull());
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  await shows("Orders hinges");
  expect(frame()).toBeNull();
}, 15_000);
