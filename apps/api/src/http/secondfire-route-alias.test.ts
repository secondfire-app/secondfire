import { Hono } from "hono";
import { expect, it } from "vitest";
import { oldNameCounter, renamedPath, serveOldRouteNames } from "./secondfire-route-alias.js";

const OLD_API = "/api/koala-pilot";
const OLD_RPC = "/rpc/koalaJohnny";

it("renames only whole path segments under the old names", () => {
  expect(renamedPath(OLD_API)).toBe("/api/secondfire");
  expect(renamedPath(`${OLD_API}/chats/1/messages`)).toBe("/api/secondfire/chats/1/messages");
  expect(renamedPath(`${OLD_RPC}/note`)).toBe("/rpc/secondfireJohnny/note");
  expect(renamedPath(`${OLD_API}s`)).toBeUndefined();
  expect(renamedPath(`${OLD_RPC}X/note`)).toBeUndefined();
  expect(renamedPath("/api/secondfire/menu")).toBeUndefined();
  expect(renamedPath(`/app${OLD_API}/menu`)).toBeUndefined();
});

it("hands the handler the request under its new path, with method, query, headers and body", async () => {
  const app = new Hono();
  app.post("/api/secondfire/echo", async (c) =>
    c.json({
      path: new URL(c.req.url).pathname,
      query: c.req.query("spazio"),
      header: c.req.header("x-test"),
      body: await c.req.text(),
    }),
  );
  serveOldRouteNames(app, () => {});
  const init = { method: "POST", headers: { "x-test": "kept" }, body: "payload" };
  const old = await app.request(`${OLD_API}/echo?spazio=a`, init);
  const current = await app.request("/api/secondfire/echo?spazio=a", init);
  expect(old.status).toBe(200);
  expect(await old.json()).toEqual(await current.json());
});

it("logs the calls to old names at most once an hour, with no path past the old name", () => {
  const logged: Record<string, number>[] = [];
  let time = 0;
  const count = oldNameCounter(
    (calls) => logged.push(calls),
    () => time,
  );
  const phone = new Request("http://api.test/", {
    headers: { "x-rakazo-mobile-app": "ios/1.0.33" },
  });
  const browser = new Request("http://api.test/", { headers: { "user-agent": "Mozilla/5.0" } });
  count(OLD_API, phone);
  count(OLD_API, phone);
  count(OLD_RPC, browser);
  time = 60 * 60 * 1000;
  count(OLD_API, browser);
  expect(logged).toEqual([
    { [`${OLD_API} ios 1.0.33`]: 1 },
    { [`${OLD_API} ios 1.0.33`]: 1, [`${OLD_RPC} other`]: 1, [`${OLD_API} other`]: 1 },
  ]);
});

it("keeps the count small and its total right when callers invent versions", () => {
  const logged: Record<string, number>[] = [];
  let time = 0;
  const count = oldNameCounter(
    (calls) => logged.push(calls),
    () => time,
  );
  const phone = (version: string) =>
    new Request("http://api.test/", { headers: { "x-rakazo-mobile-app": `ios/${version}` } });
  count(OLD_API, phone("1.0.33"));
  for (let i = 0; i < 300; i++) {
    count(OLD_API, phone(`2.0.${i}`));
    count(OLD_RPC, phone(`2.0.${i}`));
  }
  time = 60 * 60 * 1000;
  count(OLD_API, phone("2.0.0"));
  const calls = logged[1]!;
  expect(Object.keys(calls).length).toBeLessThanOrEqual(52);
  const total = (name: string) =>
    Object.entries(calls).reduce((sum, [key, n]) => (key.startsWith(name) ? sum + n : sum), 0);
  expect(total(OLD_API)).toBe(301);
  expect(total(OLD_RPC)).toBe(300);
  expect(calls[`${OLD_API} ios 2.0.0`]).toBe(2);
});
