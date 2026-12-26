import { once } from "node:events";
import type { Server } from "node:http";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { SCREEN_VISITOR_HEADER } from "@rakazo/core/node/screen-capability";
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

it("tells the API which browser opens a screen, and tells the computer nothing of it", async () => {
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
  const path = `/novnc/session/view/${Date.now() + 60_000}.sealed/embed.html`;
  const sent = request({ port, path, headers: { cookie: "signed=in" } }).end();
  const [answer] = await once(sent, "response");
  answer.resume();
  await once(answer, "end");
  expect(asked).toEqual(["signed=in"]);
  expect(served).toEqual([undefined, undefined]);
});
