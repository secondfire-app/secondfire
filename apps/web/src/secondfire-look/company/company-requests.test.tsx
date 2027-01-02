// @vitest-environment jsdom
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  at,
  bot,
  card,
  endWindow,
  OTHER_SPACE,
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
const kit = bot("kit", "Orders");
const company = [kit, bot("plan", "Plan"), bot("tour", "Tour")];
const other = (id: string, title: string) => ({
  kind: "card",
  id,
  botId: "off-site",
  title,
  createdAt: at(13),
});
const page = (...requests: unknown[]) => ({
  sources: [{ spaceId: OTHER_SPACE, name: "Shop", requests }],
});
const path = "dashboard/companyRequests";

it("keeps the local count in the bar during a company read and after a failure", async () => {
  const server = standInServer({
    bots: company,
    cards: [card(kit, "Check delivery")],
    otherSpace: "Shop",
  });
  const hold = deferred();
  server.answers[path] = () => hold.promise.then(() => page(other("q:0", "Check cost")));
  await openApp("/app/artifacts");
  await part("look-bar");
  await vi.waitFor(() => expect(server.requests).toContain(path));
  await shows("Needs you1 request");
  hold.resolve();
  await shows("Needs you2 requests");
  server.answers[path] = () => {
    throw new Error("Permission changed");
  };
  server.signal({ type: "runs" });
  await shows("Needs you1 request");
  press("Needs you1");
  await shows("Check delivery", "Other Spaces unavailable. Try again");
  expect(text()).not.toContain("Check cost");
}, 15_000);

it("keeps the row, focus and count during a chat-only refresh", async () => {
  const server = standInServer({ bots: company, otherSpace: "Shop" });
  const first = other("q:0", "Check cost");
  server.answers[path] = () => page(first);
  await openApp("/app");
  await shows("Check cost", "1 waits for you");
  const row = document.querySelector<HTMLButtonElement>(".look-needs .look-ask-row")!;
  row.focus();
  const hold = deferred();
  server.answers[path] = () => hold.promise.then(() => page(first, other("q:1", "Check color")));
  server.signal({ type: "roster", chatOnly: true });
  await vi.waitFor(() => expect(server.requests.filter((key) => key === path)).toHaveLength(2));
  expect(text()).toContain("Check cost");
  expect(text()).toContain("1 waits for you");
  expect(document.activeElement).toBe(row);
  hold.resolve();
  await shows("Check color", "2 wait for you");
}, 15_000);

it("lets an access change finish before catching up with a chat-only signal", async () => {
  const server = standInServer({ bots: company, otherSpace: "Shop" });
  const access = deferred();
  const chat = deferred();
  let reads = 0;
  server.answers[path] = () => {
    reads++;
    if (reads === 1) return page(other("q:0", "Now private"));
    if (reads === 2) return access.promise.then(() => page(other("q:1", "Allowed")));
    return chat.promise.then(() => page(other("q:2", "After chat")));
  };
  await openApp("/app");
  await shows("Now private");
  server.signal({ type: "roster" });
  await shows("Checking other Spaces…");
  await vi.waitFor(() => expect(reads).toBe(2));
  expect(text()).not.toContain("Now private");
  const rosterReads = () => server.requests.filter((key) => key === "spaces/list").length;
  const before = rosterReads();
  server.signal({ type: "roster", chatOnly: true });
  await vi.waitFor(() => expect(rosterReads()).toBeGreaterThan(before));
  expect(reads).toBe(2);
  expect(text()).not.toContain("Now private");
  access.resolve();
  await vi.waitFor(() => expect(reads).toBe(3));
  await shows("Allowed", "1 waits for you");
  chat.resolve();
  await shows("After chat");
  expect(text()).not.toContain("Now private");
}, 15_000);

it.each(["roster", "organizations", "capabilities"])(
  "drops cached titles and replaces a paged read immediately after the %s signal",
  async (type) => {
    const server = standInServer({ bots: company, otherSpace: "Shop" });
    const lastPage = deferred();
    const replacement = deferred();
    const pages: number[] = [];
    server.answers[path] = ({ cursor }) => {
      pages.push(cursor ? 2 : 1);
      if (pages.length === 1) return page(other("q:0", "Previous title"));
      if (cursor) return lastPage.promise.then(() => page());
      if (pages.length === 2)
        return {
          ...page(other("q:1", "Now private")),
          next: { spaceId: OTHER_SPACE, scope: "example" },
        };
      return replacement.promise.then(() => page(other("q:2", "Visible title")));
    };
    await openApp("/app");
    await shows("Previous title");
    server.signal({ type: "runs" });
    await vi.waitFor(() => expect(pages).toEqual([1, 1, 2]));
    server.signal({ type });
    await vi.waitFor(() => expect(pages).toEqual([1, 1, 2, 1]));
    await shows("Checking other Spaces…");
    expect(text()).not.toMatch(/Previous title|Now private/);
    lastPage.resolve();
    replacement.resolve();
    await shows("Visible title", "1 waits for you");
    expect(text()).not.toMatch(/Previous title|Now private/);
  },
  15_000,
);

it("reuses the frame's fresh queue when opening Home after another page", async () => {
  const server = standInServer({ bots: company, otherSpace: "Shop" });
  server.answers[path] = () => page(other("q:0", "Check cost"));
  await openApp("/app/artifacts");
  await part("look-bar");
  await shows("1 request");
  press("Home");
  await shows("Check cost", "from all Spaces");
  expect(server.requests.filter((name) => name === path)).toHaveLength(1);
}, 15_000);

it("shares the paged queue with the frame, counts only once and opens a card at its source", async () => {
  const server = standInServer({
    bots: company,
    cards: [card(kit, "Check delivery")],
    otherSpace: "Shop",
  });
  server.answers[path] = ({ cursor }) =>
    cursor
      ? page(other("q:0", "Check cost"), other("q:1", "Check color"))
      : {
          ...page(other("q:0", "Check cost")),
          next: { spaceId: OTHER_SPACE, scope: "example" },
        };
  const address = await openApp("/app");
  await shows("3 wait for you", "Check delivery", "Check cost", "Check color", "from all Spaces");
  expect(server.requests.filter((name) => name === path)).toHaveLength(2);
  press("All requests");
  const list = await part("home-list-requests");
  await vi.waitFor(() => expect(list.contains(document.activeElement)).toBe(true));
  const review = [...list.querySelectorAll("button")].find((item) =>
    item.textContent?.includes("Check color"),
  );
  expect(review?.textContent).toContain("Shop");
  server.answers["dashboard/list"] = ({ home }) => ({
    items: [],
    pendingCount: 0,
    bots: [],
    ...(home && { home: { takeovers: [] } }),
  });
  server.answers[path] = () => ({ sources: [] });
  review?.click();
  await vi.waitFor(() => expect(address()).toBe("/app/dashboard?card=q%3A1"));
  await vi.waitFor(() =>
    expect(
      server.calls.some((call) => call.space === OTHER_SPACE && call.path === "dashboard/list"),
    ).toBe(true),
  );
  expect(
    server.requests.some((name) => ["threads/answer", "dashboard/homeSend"].includes(name)),
  ).toBe(false);
  expect(text()).not.toContain("Check delivery");
}, 15_000);

it("does not keep another Space’s title or report an empty company after a refusal", async () => {
  const server = standInServer({ bots: company, otherSpace: "Shop" });
  server.answers[path] = () => page(other("q:3", "Open the workshop"));
  await openApp("/app");
  await shows("Open the workshop", "1 waits for you");
  server.answers[path] = () => {
    throw new Error("Permission changed");
  };
  server.signal({ type: "roster" });
  await shows("Other Spaces unavailable. Try again");
  expect(text()).not.toMatch(/Open the workshop|Nothing waits for you|Nothing to confirm/);
  server.answers[path] = () => ({ sources: [] });
  press("Other Spaces unavailable");
  await shows("Nothing to confirm");
}, 15_000);

it("lists an authorized screen with one bot and opens the chat without starting the computer", async () => {
  const name = "Shop\u202eReturns";
  const server = standInServer({ bots: [kit], otherSpace: name });
  server.answers[path] = () => ({
    sources: [
      {
        spaceId: OTHER_SPACE,
        name,
        requests: [{ kind: "screen", botId: "off-site", threadId: "test", groupId: null }],
      },
    ],
  });
  const address = await openApp("/app");
  await shows("1 request in another Space");
  expect(text()).not.toContain("Nothing waits for you.");
  press("1 request");
  await shows("Needs you at its computer", "Shop\\u{202e}Returns", "Invisible characters");
  expect(document.querySelector(".look-request-source bdi")?.getAttribute("title")).toBe(
    "Shop\\u{202e}Returns",
  );
  const item = document.querySelector<HTMLButtonElement>(".look-ask-row");
  expect(item?.textContent).toContain("Needs you at its computer");
  item!.click();
  await vi.waitFor(() => expect(address()).toBe("/app/off-site"));
  expect(server.requests.some((name) => name.startsWith("computer/"))).toBe(false);
}, 15_000);

it.each([false, true])(
  "avoids a company read without an eligible sibling, dashboard enabled %s",
  async (cards) => {
    const server = standInServer({
      bots: company,
      otherSpace: cards ? undefined : "Shop",
      labsAvailable: cards ? ["dashboard"] : [],
    });
    await openApp("/app");
    await part("look-home");
    await vi.waitFor(() => expect(server.requests).toContain("spaces/list"));
    expect(server.requests).not.toContain(path);
  },
  15_000,
);

it.each(["office", "elsewhere", "paused"] as const)(
  "keeps Home and the bar in step with the visible bots of the company (%s)",
  async (scope) => {
    const server = standInServer({ bots: [kit], otherSpace: "Shop" });
    const read = server.answers["spaces/list"]!;
    server.answers["spaces/list"] = () => {
      const { current, spaces } = read({}) as { current: object; spaces: object[] };
      return {
        current,
        spaces: [
          { ...spaces[0], inboxOrganizationId: "office" },
          {
            ...spaces[1],
            inboxOrganizationId: scope === "elsewhere" ? "another" : "office",
            paused: scope === "paused",
            bots: company.slice(1),
          },
        ],
      };
    };
    server.answers[path] = () =>
      page({
        ...other("q:7", "Check cost"),
        marked: true,
      });
    await openApp("/app");
    const pageBody = await part("look-home");
    const bar = await part("look-bar");
    if (scope === "office") {
      await shows("Check cost", "Invisible characters");
      const item = pageBody.querySelector(".look-needs .look-ask-row")!;
      expect(item.textContent).toMatch(/Invisible characters.*Check cost/s);
      expect(item.querySelectorAll('[role="note"]')).toHaveLength(1);
      expect(pageBody.querySelector(".look-few")).toBeNull();
      expect(bar.querySelector('a[href="/app?computers"]')).not.toBeNull();
    } else {
      await shows("Orders");
      expect(pageBody.querySelector(".look-few")).not.toBeNull();
      expect(bar.querySelector('a[href="/app?computers"]')).toBeNull();
      expect(pageBody.querySelector(".look-needs")).toBeNull();
      expect(server.requests).not.toContain(path);
    }
  },
  15_000,
);
