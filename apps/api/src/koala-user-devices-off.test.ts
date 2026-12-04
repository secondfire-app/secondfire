import { USER_DEVICE_PATH } from "@rakazo/contracts";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { mountKoalaUserDevicesOff } from "./koala-user-devices-off.js";

// Koala fork, collaudo 21/11/2026 (point 7): with USER_DEVICES_ENABLED=false the original mounts
// no device route, so the settings' list of computers got a 404 and the browser wrote it in the
// console on every visit. Off, the list answers that no computer is paired.
describe("the list of a person's computers while devices are off", () => {
  const app = new Hono();
  mountKoalaUserDevicesOff(app, async (request) =>
    request.headers.get("cookie") === "session=ok" ? { userId: "u1" } : null,
  );

  it("is empty for a person signed in, and never cached", async () => {
    const response = await app.request(USER_DEVICE_PATH, { headers: { cookie: "session=ok" } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ devices: [], phones: [] });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("refuses without a sign-in, like the original list", async () => {
    const response = await app.request(USER_DEVICE_PATH);
    expect(response.status).toBe(401);
  });

  it("pairs nothing: every other device path stays unknown", async () => {
    const pair = await app.request(`${USER_DEVICE_PATH}/pair`, {
      method: "POST",
      headers: { cookie: "session=ok", "content-type": "application/json" },
      body: "{}",
    });
    expect(pair.status).toBe(404);
  });
});
