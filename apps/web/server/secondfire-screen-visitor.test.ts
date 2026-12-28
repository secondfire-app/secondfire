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
import { afterEach, beforeEach, expect, it } from "vitest";
import { WebSocketServer } from "ws";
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

/** What the API was told, with the cookies it was given. */
let asked: { path: string; use?: string; cookies?: string }[];
/** What reached the computer. */
let served: { url: string; told: unknown[] }[];
let port: number;
beforeEach(async () => {
  [asked, served] = [[], []];
  const screenServer = createServer((req, res) => {
    served.push({ url: req.url!, told: [req.headers.cookie, req.headers[SCREEN_VISITOR_HEADER]] });
    const page = req.url!.includes(".html");
    res.setHeader("content-type", page ? "text/html" : "text/javascript");
    res.setHeader("cache-control", "max-age=600");
    res.end(page ? "<html><head><title>Screen</title></head></html>" : "screen");
  });
  new WebSocketServer({ server: screenServer }).on("connection", (_, req) => {
    served.push({ url: req.url!, told: [req.headers.cookie, req.headers[SCREEN_VISITOR_HEADER]] });
  });
  const screen = await listen(screenServer);
  const api = await listen(
    createServer(async (req, res) => {
      const body = JSON.parse(Buffer.concat(await req.toArray()).toString());
      asked.push({ ...body, cookies: req.headers[SCREEN_VISITOR_HEADER] });
      res.setHeader("content-type", "application/json");
      const path = `/${body.path.split("?")[0].split("/").slice(5).join("/")}`;
      const at = { protocol: "http:", hostname: "127.0.0.1", port: screen, path };
      const opened = body.use === "page" && { ticket: "the-ticket", device: "the-phone" };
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
      log: { info: () => {}, warn: () => {} },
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
const open = async (path: string) => {
  const sent = request({ port, path, headers: { cookie: "signed=in" } }).end();
  const [answer] = await once(sent, "response");
  const body = Buffer.concat(await answer.toArray()).toString();
  return { headers: answer.headers, body };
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
  expect(served.flatMap(({ told }) => told)).toEqual(Array(10).fill(undefined));
});

it("gives the page of Pilot's screen a ticket for its connection, and lets no browser keep or tell the link", async () => {
  const pilots = link({ ...own, link: "once" });
  const { headers, body } = await open(pilots);
  const kept = { "cache-control": "no-store, no-transform", "referrer-policy": "no-referrer" };
  expect(headers).toMatchObject(kept);
  expect(headers["set-cookie"]).toEqual([
    "secondfire_screen=the-phone; Path=/novnc/; HttpOnly; SameSite=Strict; Max-Age=3600",
  ]);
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
