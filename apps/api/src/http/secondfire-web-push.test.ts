import { Hono } from "hono";
import { expect, it } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router-test-support.js";
import { mountRpcRoute } from "./rpc-route.js";

it("checks only the signed-in browser when the default Space is unavailable", async () => {
  const app = new Hono();
  const router = createRouter({
    prisma: {},
    pushTokens: {
      web: {
        open: async (_id: string, user: string, session: string) =>
          user === "owner" && session === "current",
      },
    },
  } as unknown as RouterDeps);
  const origin = "https://app.example.test";
  const read = async (request: Request) =>
    request.headers.has("cookie") ? { user: { id: "owner" }, session: { id: "current" } } : null;
  mountRpcRoute(
    app,
    router,
    async () => null,
    { webOrigin: origin, apiUrl: origin, authUrl: origin, maxUploadSizeBytes: 100000 },
    undefined,
    read as never,
  );
  const check = (cookie: boolean) =>
    app.request("/rpc/notifications/webPushOpen", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cookie ? { cookie: "session=fixture" } : {}),
      },
      body: JSON.stringify({ json: { id: "a".repeat(64) } }),
    });
  expect((await check(false)).status).toBe(401);
  expect(await (await check(true)).json()).toEqual({ json: true });
});
