import type { UserDeviceList } from "@rakazo/contracts";
import { USER_DEVICE_PATH } from "@rakazo/contracts";
import type { Hono } from "hono";

/**
 * Koala fork, collaudo 21/11/2026: with USER_DEVICES_ENABLED=false (no «Use this Mac»), the
 * original mounts no device route and the settings' list of computers got a 404, which the
 * browser writes in the console. Off, only the list answers: no computer is paired, none can be.
 */
export function mountKoalaUserDevicesOff(
  app: Hono,
  session: (request: Request) => Promise<{ userId: string } | null>,
) {
  app.get(USER_DEVICE_PATH, async (c) => {
    c.header("cache-control", "no-store");
    if (!(await session(c.req.raw))) return c.json({ error: "Unauthorized" }, 401);
    return c.json({ devices: [], phones: [] } satisfies UserDeviceList);
  });
}
