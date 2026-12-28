import { once } from "node:events";
import type { Server } from "node:http";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { runInNewContext } from "node:vm";
import {
  SCREEN_VISITOR_HEADER,
  sealScreenCapability,
} from "@secondfire/core/node/screen-capability";
import type { PilotScreenScope } from "@secondfire/core/node/secondfire-pilot-screen";
import { SCREEN_KEY_HEADER } from "@secondfire/core/node/secondfire-pilot-screen";
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket as WebSocketClient, WebSocketServer } from "ws";
import type { Middleware, WebServerHost, WebServerSettings } from "./preview-middleware.js";
import { attachNovncProxy } from "./preview-middleware.js";

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});
async function listen(server: Server) {
  servers.push(server.listen(0, "127.0.0.1"));
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

/** What the API was told, with the cookies and the key it was given. */
let asked: { path: string; use?: string; cookies?: string; key?: string }[];
/** What reached the computer. */
let served: { url: string; told: unknown[] }[];
/** What the web server wrote in its log. */
let logged: unknown[];
/** Where the computer sends whoever opens its page. */
let elsewhere: string | undefined;
/** The page is on its way for as long as this is not over. */
let slow: Promise<unknown> | undefined;
let port: number;
beforeEach(async () => {
  [asked, served, logged, elsewhere, slow] = [[], [], [], undefined, undefined];
  const screenServer = createServer(async (req, res) => {
    const { cookie, [SCREEN_VISITOR_HEADER]: visitor, [SCREEN_KEY_HEADER]: key } = req.headers;
    served.push({ url: req.url!, told: [cookie, visitor, key].filter(Boolean) });
    if (elsewhere) {
      const refresh = `0;url=${elsewhere}`;
      return void res.writeHead(302, { location: elsewhere, refresh }).end();
    }
    await slow;
    const page = req.url!.includes(".html");
    res.setHeader("content-type", page ? "text/html" : "text/javascript");
    res.setHeader("cache-control", "max-age=600");
    res.end(page ? "<html><head><title>Screen</title></head></html>" : "screen");
  });
  new WebSocketServer({ server: screenServer }).on("connection", (_, req) => {
    served.push({ url: req.url!, told: [req.headers.cookie].filter(Boolean) });
  });
  const screen = await listen(screenServer);
  const api = await listen(
    createServer(async (req, res) => {
      const body = JSON.parse(Buffer.concat(await req.toArray()).toString());
      const { [SCREEN_VISITOR_HEADER]: cookies, [SCREEN_KEY_HEADER]: key } = req.headers;
      asked.push({ ...body, cookies, key });
      res.setHeader("content-type", "application/json");
      const path = `/${body.path.split("?")[0].split("/").slice(5).join("/")}`;
      const at = { protocol: "http:", hostname: "127.0.0.1", port: screen, path };
      const opened = body.use === "page" && { ticket: "the-ticket" };
      res.end(JSON.stringify({ ...at, interactive: false, ...opened }));
    }),
  );
  const chain: Middleware[] = [];
  const web = createServer((req, res) => chain[0]!(req, res, () => res.end()));
  attachNovncProxy(
    { middlewares: { use: (one) => chain.push(one) }, httpServer: web } as WebServerHost,
    {
      api: `http://127.0.0.1:${api}`,
      screenProxySecret: () => "fake-secret",
      log: {
        info: (...said: unknown[]) => logged.push(said),
        warn: (...said: unknown[]) => logged.push(said),
      },
    } as unknown as WebServerSettings,
  );
  port = await listen(web);
});

const link = (pilot?: PilotScreenScope) => {
  const scope = { botId: "bot", computerId: "computer", botGeneration: 1, computerGeneration: 1 };
  const screenAt = "http://127.0.0.1:49152/embed.html";
  const origin = "https://app.example";
  const sealed = { ...scope, controlLeaseId: null, pilot };
  return new URL(sealScreenCapability(screenAt, "fake-secret", origin, sealed)).pathname;
};
const open = async (path: string, more = {}) => {
  const sent = request({ port, path, headers: { cookie: "signed=in", ...more } }).end();
  const [answer] = await once(sent, "response");
  const body = Buffer.concat(await answer.toArray()).toString();
  return { status: answer.statusCode, headers: answer.headers, body };
};
const own = { viewer: "person", browser: "own", session: "session 1" };

it("tells the API which browser opens Pilot's screen and no other, and tells the computer nothing of it", async () => {
  const pilots = link({ ...own, cookie: true });
  await open(pilots);
  await open(`${pilots}?rakazo_probe=1`);
  // What that page loads next, the bot's own screen, and one that is not ours.
  await open(pilots.replace("embed.html", "core/rfb.js"));
  await open(link({ viewer: "person" }));
  await open(link());
  await open(`/novnc/session/view/${Date.now() + 60_000}.sealed/embed.html`);
  expect(asked.map(({ use, cookies }) => [use, cookies])).toEqual([
    ["page", "signed=in"],
    ["probe", "signed=in"],
    ["asset", undefined],
    ...Array(3).fill([undefined, undefined]),
  ]);
  expect(served.map(({ told }) => told)).toEqual(Array(5).fill([]));
});

it("gives the page of Pilot's screen a ticket for its connection, and lets no browser keep or tell the link", async () => {
  const pilots = link({ ...own, cookie: true });
  const { headers, body } = await open(pilots);
  const kept = { "cache-control": "no-store, no-transform", "referrer-policy": "no-referrer" };
  expect(headers).toMatchObject(kept);
  expect((await open(pilots.replace("embed.html", "core/rfb.js"))).headers).toMatchObject(kept);

  // The page runs this before anything of its own.
  const [, script] = /<head><script>([\s\S]*?)<\/script>/.exec(body)!;
  const window: Record<string, unknown> = { WebSocket, location: { href: "http://unused/" } };
  runInNewContext(script!, { window, URL });
  const at = `ws://127.0.0.1:${port}/${pilots.replace("embed.html", "websockify")}`;
  const socket = new (window.WebSocket as typeof WebSocket)(at, ["binary"]);
  await once(socket, "open");
  expect(asked.at(-1)).toMatchObject({
    use: "socket",
    path: `${pilots.replace("embed.html", "websockify")}?ticket=the-ticket`,
  });
  socket.close();

  const others = await open(link());
  expect(others.body).not.toContain("the-ticket");
  expect(others.headers["referrer-policy"]).toBeUndefined();
  expect((await open(link().replace("embed.html", "core/rfb.js"))).headers["cache-control"]).toBe(
    "max-age=600, no-transform",
  );
});

it("tells the key of an app to the API alone, for the page and nothing else", async () => {
  const phone = link({ ...own, key: "hash" });
  const shown = { [SCREEN_KEY_HEADER]: "the-key" };
  const { headers, body } = await open(phone, shown);
  await open(phone.replace("embed.html", "core/rfb.js"), shown);
  await open(link({ viewer: "person" }), shown);
  await open(`${phone}?rakazo_probe=1`, shown);
  expect(asked.map(({ use, key }) => [use, key])).toEqual([
    ["page", "the-key"],
    ["asset", undefined],
    [undefined, undefined],
    ["probe", undefined],
  ]);
  expect(served.map(({ told }) => told)).toEqual([[], [], []]);
  // Nor does the phone take it along to wherever the computer would send it.
  elsewhere = "https://elsewhere.example/";
  const sent = await open(phone, shown);
  expect([sent.headers.location, sent.headers.refresh]).toEqual([undefined, undefined]);
  expect((await open(link(), shown)).headers).toMatchObject({ location: elsewhere, refresh: /./ });
  expect(JSON.stringify([headers, body, sent, logged])).not.toContain("the-key");
});

it("asks again without the key, while the page, a file or the connection is open", async () => {
  const phone = link({ ...own, key: "hash" });
  const shown = { [SCREEN_KEY_HEADER]: "the-key" };
  const response = deferred();
  slow = response.promise;
  const page = open(phone, shown);
  const file = open(phone.replace("embed.html", "core/rfb.js"), shown);
  const at = `ws://127.0.0.1:${port}/${phone.replace("embed.html", "websockify")}?ticket=one`;
  const socket = new WebSocketClient(at, ["binary"], { headers: shown });
  await once(socket, "open");
  await vi.waitFor(
    () => expect(asked.filter(({ use }) => use === "recheck")).toHaveLength(3),
    5_000,
  );
  response.resolve();
  expect([(await page).status, (await file).status]).toEqual([200, 200]);
  socket.close();
  const opening = asked.filter(({ use }) => use === "page");
  expect(opening.map(({ key }) => key)).toEqual(["the-key"]);
  expect(asked.filter((one) => one.use !== "page" && one.key)).toEqual([]);
  // Who asks is still told: the API goes by the person.
  expect(asked.find(({ use, path }) => use === "recheck" && path === phone)?.cookies).toBe(
    "signed=in",
  );
});

it("asks to update an app that opens the page without a key, and lets nobody in by that", async () => {
  const phone = link({ ...own, key: "hash" });
  const italian = await open(phone, { "accept-language": "it-IT,it;q=0.9,en;q=0.8" });
  expect(italian).toMatchObject({ status: 200, headers: { "cache-control": /no-store/ } });
  expect(italian.body).toContain("Aggiorna l’app per vedere lo schermo");
  const { body } = await open(phone, { "accept-language": "de-DE" });
  expect(body).toContain("Update the app to see the screen");
  // The app shows no key on Android, however new it is.
  const agent =
    "Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 Chrome/143.0 Mobile";
  const android = (lang: string) => open(phone, { "accept-language": lang, "user-agent": agent });
  expect((await android("it-IT")).body).toContain(
    "Lo schermo di Pilot non è ancora disponibile su Android",
  );
  expect((await android("en-GB")).body).toContain("Pilot’s screen is not available on Android yet");
  // The app is told that the page is there, or it would call it a broken connection.
  const said: string[] = [];
  const [, script] = /<script>([\s\S]*?)<\/script>/.exec(body)!;
  runInNewContext(script!, {
    window: { ReactNativeWebView: { postMessage: (one: string) => said.push(one) } },
  });
  expect(said).toEqual(['{"rakazoScreen":"connected"}']);
  expect([asked, served]).toEqual([[], []]);
  // A browser that is not signed in is no app: the API refuses it.
  await open(link({ ...own, cookie: true }));
  expect(asked).toHaveLength(1);
});
