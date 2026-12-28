import { os } from "@orpc/server";
import { ATTACHMENT_MAX_BYTES } from "@secondfire/contracts";
import {
  addScreenProxyCapability,
  SCREEN_TARGET_ENDPOINT,
} from "@secondfire/core/node/screen-capability";
import type { PrismaClient } from "@secondfire/db";
import type { WebAliasAccessConfig } from "@secondfire/secondfire/web-alias-access";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { webAliasAccessMiddleware } from "../auth/secondfire-web-alias.js";
import { mountRpcRoute } from "../http/rpc-route.js";
import { mountScreenTarget } from "./screen-proxy.js";

const canonical = "https://apex.example.test";
const transition = "https://legacy.example.test";
const secret = "fake-screen-secret";
const config: WebAliasAccessConfig = {
  origin: canonical,
  host: new URL(canonical).host,
  organizationId: "org_fixture",
  spaceId: "space_fixture",
  allowedUserIds: new Set(["user_fixture"]),
  isCanonicalOrigin: true,
  transitionOrigins: new Set([transition]),
  transitionHosts: new Set([new URL(transition).host]),
};

function setup() {
  const findFirst = vi.fn(async () => ({
    screenGeneration: 1,
    state: "running",
    providerRef: "fake-provider",
  }));
  const app = new Hono();
  app.use(
    "*",
    webAliasAccessMiddleware(config, async () => true),
  );
  mountScreenTarget(app, { computer: { findFirst } } as unknown as PrismaClient, secret);
  const screenUrl = addScreenProxyCapability(
    "http://127.0.0.1:5901/embed.html?view_only=true",
    secret,
    canonical,
    {
      botId: "bot_fixture",
      computerId: "computer_fixture",
      botGeneration: 1,
      computerGeneration: 1,
      controlLeaseId: null,
    },
  );
  const path = new URL(screenUrl).pathname;
  const request = (
    headers: Record<string, string> = {},
    peer: string | null = "172.18.0.3",
    screenPath = path,
  ) =>
    app.fetch(
      new Request(`http://api:3100${SCREEN_TARGET_ENDPOINT}`, {
        method: "POST",
        headers: {
          host: "api:3100",
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
          ...headers,
        },
        body: JSON.stringify({ path: screenPath }),
      }),
      peer === null ? undefined : { incoming: { socket: { remoteAddress: peer } } },
    );
  return { app, request, findFirst, path, screenUrl };
}

it.each([
  ["api:3100", "172.18.0.3"],
  ["[fd00::5]:3100", "fd00::3"],
])("authorizes the page and socket over a direct API connection to %s", async (host, peer) => {
  const { request, path } = setup();
  const page = await request({ host }, peer);
  expect(page.status, await page.clone().text()).toBe(200);
  await expect(page.json()).resolves.toMatchObject({ interactive: false });
  const socket = await request({ host }, peer, path.replace(/embed\.html$/, "websockify"));
  expect(socket.status).toBe(200);
});

it("never exposes the screen target to either public ingress, even with proxy credentials", async () => {
  const { request, findFirst } = setup();
  for (const origin of [canonical, transition]) {
    const host = new URL(origin).host;
    expect((await request({ host })).status).toBe(403);
    expect((await request({ "x-forwarded-host": host })).status).toBe(403);
  }
  expect((await request({}, "198.51.100.3")).status).toBe(403);
  expect((await request({}, null)).status).toBe(403);
  expect((await request({ origin: "rakazo://" })).status).toBe(403);
  expect((await request({ authorization: "Bearer wrong-secret" })).status).toBe(403);
  expect(findFirst).not.toHaveBeenCalled();
});

it.each(["api.internal.example.test:3100", "172.18.0.4:3100"])(
  "fails closed when API_PROXY_TARGET sends Host %s despite a private peer",
  async (host) => {
    const { request, findFirst } = setup();
    expect((await request({ host })).status).toBe(403);
    expect(findFirst).not.toHaveBeenCalled();
  },
);

it("reports the canonical native RPC refusal before issuing a link the WebView could load", async () => {
  const { app, screenUrl } = setup();
  const status = vi.fn(() => ({ state: "running" }));
  const issue = vi.fn(() => ({ url: screenUrl }));
  const router = { computer: { status: os.handler(status), screenUrl: os.handler(issue) } };
  const session = { actor: { userId: "user_fixture", spaceId: config.spaceId } };
  mountRpcRoute(app, router as never, (async () => session) as never, {
    webOrigin: canonical,
    authUrl: canonical,
    apiUrl: canonical,
    maxUploadSizeBytes: ATTACHMENT_MAX_BYTES,
  });
  const rpc = (origin: string, action: string) =>
    app.request(`/rpc/computer/${action}`, {
      method: "POST",
      headers: {
        host: "api:3100",
        "x-forwarded-host": new URL(origin).host,
        origin: "rakazo://",
        authorization: "Bearer fake-session-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ json: { botId: "bot_fixture" } }),
    });

  for (const action of ["status", "screenUrl"]) {
    const denied = await rpc(canonical, action);
    expect(denied.status).toBe(403);
    await expect(denied.json()).resolves.toMatchObject({
      json: { code: "FORBIDDEN", message: "This action is not available on this address." },
    });
  }
  expect(status).not.toHaveBeenCalled();
  expect(issue).not.toHaveBeenCalled();
  expect((await rpc(transition, "status")).status).toBe(200);
  const allowed = await rpc(transition, "screenUrl");
  expect(allowed.status).toBe(200);
  await expect(allowed.json()).resolves.toEqual({ json: { url: screenUrl } });
});
