import {
  addScreenProxyCapability,
  SCREEN_TARGET_ENDPOINT,
} from "@rakazo/core/node/screen-capability";
import type { PrismaClient } from "@rakazo/db";
import type { WebAliasAccessConfig } from "@rakazo/koala-pilot/web-alias-access";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { webAliasAccessMiddleware } from "../auth/koala-web-alias.js";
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
  return { request, findFirst, path };
}

it("lets the web screen proxy authorize the page and socket on its direct API connection", async () => {
  const { request, path } = setup();
  const page = await request();
  expect(page.status, await page.clone().text()).toBe(200);
  await expect(page.json()).resolves.toMatchObject({ interactive: false });
  const socket = await request({}, "172.18.0.3", path.replace(/embed\.html$/, "websockify"));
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
