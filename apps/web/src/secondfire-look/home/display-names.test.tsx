// @vitest-environment jsdom
import type { Space } from "@secondfire/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bot,
  endWindow,
  openApp,
  part,
  run,
  shows,
  standInServer,
  startWindow,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);

const raw = "Clien\u202eit";
const code = "Clien\\u{202e}it";
const sales = bot("sales", raw, { description: "Tracks new orders" });
const team = [sales, bot("quotes", "Quotes"), bot("ledger", "Ledger")];

it("shows a direction code in the day and its tooltip", async () => {
  standInServer({ bots: team, active: [run(sales, "running", "Checking orders")] });
  await openApp("/app");
  const name = await vi.waitFor(() => {
    const row = document.querySelector('.look-who[href="/app/sales"] b');
    expect(row).toBeTruthy();
    return row!;
  }, 5000);
  expect(name.textContent).toBe(code);
  expect(name.getAttribute("title")).toBe(code);
  expect(sales.name).toBe(raw);
}, 15000);

it("uses the same visible code for a bot tile and its accessible name", async () => {
  standInServer({ bots: [sales], active: [run(sales, "running", "Checking orders")] });
  await openApp("/app");
  const tile = await part("look-bot");
  await shows("Tracks new orders");
  expect(document.querySelector(".look-head-few")?.textContent).toContain(`${code} is at work.`);
  expect(tile.querySelector("h2 a")?.textContent).toBe(code);
  expect(tile.getAttribute("aria-label")).toBe(code);
  expect(tile.querySelector("textarea")?.placeholder).toContain(code);
}, 15000);

it("keeps direction codes visible when introducing a first bot", async () => {
  standInServer({ bots: [sales], firstDay: true });
  await openApp("/app");
  await shows("Here is");
  expect(document.querySelector(".look-head-few")?.textContent).toContain(`Here is ${code}.`);
}, 15000);

it.each(["bot", "group"])(
  "shows direction codes in the %s name of a screen request",
  async (which) => {
    const server = standInServer({ bots: team });
    const roster = server.answers["spaces/list"]!({}) as { current: Space };
    server.answers["spaces/list"] = () => ({
      ...roster,
      current: {
        ...roster.current,
        groups: [{ id: "room", name: "Team\u2067Blue", botIds: [sales.id] }],
      },
    });
    server.answers["dashboard/list"] = () => ({
      items: [],
      pendingCount: 0,
      bots: [],
      home: { takeovers: [{ botId: sales.id, threadId: sales.threadId, groupId: "room" }] },
    });
    await openApp("/app");
    await shows("Needs you at its computer");
    const row = document.querySelector('.look-ask-row[href="/app/g/room"]');
    expect(row?.textContent).toContain(which === "bot" ? code : "Team\\u{2067}Blue");
  },
  15000,
);

it("shows a code in the waiting Space name when the dashboard is unavailable", async () => {
  const server = standInServer({ bots: [sales], otherSpace: raw, labsAvailable: [] });
  const roster = server.answers["spaces/list"]!({}) as { spaces: Space[] };
  const waiting = bot("other", "Returns", {
    threadStatus: "waiting_input",
    conversationMode: "private",
  });
  server.answers["spaces/list"] = () => ({
    ...roster,
    spaces: roster.spaces.map((space) =>
      space.name === raw ? { ...space, bots: [waiting] } : space,
    ),
  });
  await openApp("/app");
  await shows("Someone waits for you in");
  expect(document.querySelector(".look-elsewhere button")?.textContent).toBe(code);
}, 15000);
