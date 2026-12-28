import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  openScreenCapability,
  SCREEN_VISITOR_HEADER,
  sealScreenCapability,
} from "@secondfire/core/node/screen-capability";
import {
  SCREEN_KEY_HEADER,
  SCREEN_TICKET_PARAM,
} from "@secondfire/core/node/secondfire-pilot-screen";
import { WebSocketServer } from "ws";
import type { Middleware, WebServerHost, WebServerSettings } from "../../server/preview-middleware";
import { attachNovncProxy } from "../../server/preview-middleware";

const SECRET = "fake-pilot-screen-secret";
/** Connects as noVNC does, and says what noVNC's page says. */
const SCREEN = `<!doctype html><html><head><title>Screen</title></head><body>
<script type="module" src="./core/rfb.js"></script></body></html>`;
const VIEWER = `
const say = (state) => {
  document.body.textContent = state;
  window.parent.postMessage({ screen: state }, "*");
};
const socket = new WebSocket(new URL("./websockify", location.href).href.replace(/^http/, "ws"), ["binary"]);
let on = false;
socket.onmessage = () => { on = true; say("connected"); };
socket.onclose = () => say(on ? "dropped" : "refused");`;

const servers: Server[] = [];
async function listen(server: Server) {
  servers.push(server.listen(0, "127.0.0.1"));
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

let origin: string;
let screen: WebSocketServer;
let screenPort: number;
/** Every ticket that was shown, and whether it opened a connection. */
let shown: [ticket: string | null, opened: boolean][];

// The API's part, as `openPilotScreen` answers it: that one is tried on PostgreSQL.
const tickets = new Set<string>();
function answer(path: string, use: string, cookies = "", key?: string) {
  const { pilot } = openScreenCapability(path, SECRET)!.scope;
  if (use === "socket") {
    const ticket = new URL(path, origin).searchParams.get(SCREEN_TICKET_PARAM);
    const opened = tickets.delete(ticket ?? "");
    shown.push([ticket, opened]);
    return opened ? {} : undefined;
  }
  if (use !== "page") return {};
  if (pilot!.key ? key !== pilot!.key : !cookies.split("; ").includes("signed=in")) return;
  const ticket = randomBytes(24).toString("base64url");
  tickets.add(ticket);
  return { ticket };
}

test.beforeAll(async () => {
  const computer = createServer((req, res) => {
    const page = req.url!.includes(".html");
    res.setHeader("content-type", page ? "text/html" : "text/javascript");
    res.end(page ? SCREEN : VIEWER);
  });
  screen = new WebSocketServer({ server: computer }).on("connection", (one) => one.send("ready"));
  screenPort = await listen(computer);
  const api = await listen(
    createServer(async (req, res) => {
      const { path, use } = JSON.parse(Buffer.concat(await req.toArray()).toString());
      const { [SCREEN_VISITOR_HEADER]: cookies, [SCREEN_KEY_HEADER]: key } = req.headers;
      const reply = answer(path, use, cookies as string | undefined, key as string | undefined);
      if (!reply) return void res.writeHead(403).end();
      const at = `/${path.split("?")[0].split("/").slice(5).join("/")}`;
      res.setHeader("content-type", "application/json");
      const target = { protocol: "http:", hostname: "127.0.0.1", port: screenPort, path: at };
      res.end(JSON.stringify({ ...target, interactive: false, ...reply }));
    }),
  );
  const chain: Middleware[] = [];
  const web = createServer((req, res) =>
    chain[0]!(req, res, () => {
      res.setHeader("content-type", "text/html");
      res.end("<!doctype html><title>App</title><body></body>");
    }),
  );
  attachNovncProxy(
    { middlewares: { use: (one) => chain.push(one) }, httpServer: web } as WebServerHost,
    {
      api: `http://127.0.0.1:${api}`,
      screenProxySecret: () => SECRET,
      log: { info: () => {}, warn: () => {} },
    } as unknown as WebServerSettings,
  );
  origin = `http://127.0.0.1:${await listen(web)}`;
});
test.beforeEach(() => {
  shown = [];
});
test.afterAll(() => {
  for (const one of screen.clients) one.terminate();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

const linkFor = (whose: { cookie: true } | { key: string }) =>
  sealScreenCapability(`http://127.0.0.1:${screenPort}/embed.html`, SECRET, origin, {
    botId: "bot",
    computerId: "computer",
    botGeneration: 1,
    computerGeneration: 1,
    controlLeaseId: null,
    pilot: { viewer: "person", browser: "own", session: "session 1", ...whose },
  });
const signIn = (context: BrowserContext) =>
  context.addCookies([
    { name: "signed", value: "in", url: origin, httpOnly: true, sameSite: "Lax" },
  ]);
/** A frame put in place of the last one, which is how the app reloads a screen that dropped. */
const showIn = (page: Page, url: string) =>
  page.evaluate((src) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
    frame.src = src;
    document.body.replaceChildren(frame);
  }, url);
const drop = () => {
  for (const one of screen.clients) one.terminate();
};
/** The connection of a page that somebody copied, ticket included. */
const again = (page: Page, url: string, ticket: string | null) =>
  page.evaluate(
    (at) =>
      new Promise<string>((resolve) => {
        const socket = new WebSocket(at);
        socket.onmessage = () => resolve("connected");
        socket.onclose = () => resolve("refused");
      }),
    `${url.replace(/^http/, "ws").replace(/embed\.html.*/, "websockify")}?${SCREEN_TICKET_PARAM}=${ticket}`,
  );

test("the app's window connects, and after a drop the same link connects with a new ticket", async ({
  page,
  context,
  browser,
}) => {
  await signIn(context);
  await page.goto(origin);
  const link = linkFor({ cookie: true });
  const body = page.frameLocator("iframe").locator("body");
  await showIn(page, link);
  await expect(body).toHaveText("connected");
  drop();
  await expect(body).toHaveText("dropped");
  await showIn(page, link);
  await expect(body).toHaveText("connected");

  const [[first], [second]] = shown as [[string, boolean], [string, boolean]];
  expect(shown).toEqual([
    [expect.stringMatching(/^[\w-]{32}$/), true],
    [expect.stringMatching(/^[\w-]{32}$/), true],
  ]);
  expect(second).not.toBe(first);
  for (const ticket of [first, second, null])
    expect(await again(page, link, ticket)).toBe("refused");

  const stranger = await browser.newContext();
  try {
    expect((await (await stranger.newPage()).goto(link))?.status()).toBe(403);
  } finally {
    await stranger.close();
  }
});

test("the app of a phone, which has no sign-in cookie, opens its link again with its key", async ({
  page,
}) => {
  const link = linkFor({ key: "the-key" });
  // A preview, or an app from before the key, comes first. It is told what to do and takes nothing.
  await page.addInitScript(() => {
    Object.assign(window, {
      ReactNativeWebView: { postMessage: (said: string) => (document.title = said) },
    });
  });
  await page.goto(link);
  await expect(page.locator("p")).toHaveText("Update the app to see the screen");
  await expect(page).toHaveTitle('{"rakazoScreen":"connected"}');
  expect(shown).toEqual([]);

  // As the app does: with the page, and with nothing that the page loads.
  await page.route(link, (route) =>
    route.continue({ headers: { ...route.request().headers(), [SCREEN_KEY_HEADER]: "the-key" } }),
  );
  await page.goto(link);
  await expect(page.locator("body")).toHaveText("connected");
  drop();
  await expect(page.locator("body")).toHaveText("dropped");
  await page.reload();
  await expect(page.locator("body")).toHaveText("connected");
  expect(shown.map(([, opened]) => opened)).toEqual([true, true]);
  expect(shown[0]![0]).not.toBe(shown[1]![0]);
});
