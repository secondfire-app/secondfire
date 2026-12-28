import { once } from "node:events";
import type { Server } from "node:http";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import type { PilotScreenScope } from "@secondfire/core/node/screen-capability";
import {
  SCREEN_VISITOR_HEADER,
  sealScreenCapability,
} from "@secondfire/core/node/screen-capability";
import { afterEach, expect, it } from "vitest";
import type { Middleware, WebServerHost, WebServerSettings } from "./preview-middleware.js";
import { attachNovncProxy } from "./preview-middleware.js";

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});
async function listen(server: Server) {
  servers.push(server.listen(0, "127.0.0.1"));
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

it("tells the API which browser opens Pilot's screen and no other, and tells the computer nothing of it", async () => {
  const asked: unknown[] = [];
  const served: unknown[] = [];
  const screen = await listen(
    createServer((req, res) => {
      served.push(req.headers.cookie, req.headers[SCREEN_VISITOR_HEADER]);
      res.end("screen");
    }),
  );
  const api = await listen(
    createServer((req, res) => {
      asked.push(req.headers[SCREEN_VISITOR_HEADER]);
      res.setHeader("content-type", "application/json");
      const at = { protocol: "http:", hostname: "127.0.0.1", port: screen, path: "/embed.html" };
      res.end(JSON.stringify({ ...at, interactive: false }));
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
  const port = await listen(web);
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
    answer.resume();
    await once(answer, "end");
  };
  const pilots = { viewer: "person", browser: "own", session: "session 1" };
  await open(link({ ...pilots, cookie: true }));
  expect(asked).toEqual(["signed=in"]);
  // What that page loads next, a phone's link, the bot's own screen, and one that is not ours.
  await open(link({ ...pilots, cookie: true }).replace("embed.html", "core/rfb.js"));
  await open(link(pilots));
  await open(link({ viewer: "person" }));
  await open(link());
  await open(`/novnc/session/view/${Date.now() + 60_000}.sealed/embed.html`);
  expect(asked.slice(1)).toEqual(Array(5).fill(undefined));
  expect(new Set(served)).toEqual(new Set([undefined]));
});
