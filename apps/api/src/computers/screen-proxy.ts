import { hasActiveComputerControl } from "@secondfire/adapters";
import {
  openScreenCapability,
  SCREEN_TARGET_ENDPOINT,
  SCREEN_VISITOR_HEADER, // SECONDFIRE: freefall-engine
} from "@secondfire/core/node/screen-capability";
import type { PilotScreenUse } from "@secondfire/core/node/secondfire-pilot-screen"; // SECONDFIRE: freefall-engine
import { SCREEN_KEY_HEADER } from "@secondfire/core/node/secondfire-pilot-screen"; // SECONDFIRE: freefall-engine
import { secretEquals } from "@secondfire/core/node/secret-equals";
import type { PrismaClient } from "@secondfire/db";
import { computerServesBot, runAsSystem } from "@secondfire/db";
import type { Hono } from "hono";
import { requestBodyLimit } from "../http/request-body-limit.js";
import { openPilotScreen } from "./secondfire-pilot-screen.js"; // SECONDFIRE: freefall-engine

export function mountScreenTarget(
  app: Hono,
  prisma: PrismaClient,
  secret: string,
  signedIn?: (cookie: string) => Promise<string | undefined>, // SECONDFIRE: freefall-engine
) {
  app.post(SCREEN_TARGET_ENDPOINT, requestBodyLimit(16 * 1024), async (c) => {
    c.header("cache-control", "no-store");
    if (!secret || !secretEquals(c.req.header("authorization"), `Bearer ${secret}`))
      return c.body(null, 403);
    const body: unknown = await c.req.json().catch(() => null); // SECONDFIRE: freefall-engine
    const parsed =
      typeof body === "object" && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : null;
    const path = parsed?.path;
    if (!parsed || typeof path !== "string") return c.body(null, 403);
    const capability = openScreenCapability(path, secret);
    if (!capability) return c.body(null, 403);
    const { scope, target } = capability;
    // The sealed capability, not a session, names the bot and computer.
    const computer = await runAsSystem("check a screen proxy capability", () =>
      prisma.computer.findFirst({
        where: {
          id: scope.computerId,
          AND: [
            computerServesBot(scope.botId, { screenGeneration: scope.botGeneration }),
            // A private bot's shared computer is off, so a link from its shared days stops working.
            {
              OR: [
                { scope: "member" },
                { bots: { some: { id: scope.botId, conversationMode: { not: "private" } } } },
              ],
            },
          ],
        },
        select: {
          screenGeneration: true,
          providerRef: true,
          state: true,
          controlHolder: true,
          controlLeaseId: true,
          controlBotId: true,
          controlLeaseExpiresAt: true,
        },
      }),
    );
    if (
      !computer ||
      computer.screenGeneration !== scope.computerGeneration ||
      !computer.providerRef ||
      !["running", "booting", "suspending"].includes(computer.state) ||
      (target.interactive &&
        (!hasActiveComputerControl(computer) ||
          !scope.controlLeaseId ||
          computer.controlLeaseId !== scope.controlLeaseId ||
          computer.controlBotId !== scope.botId))
    )
      return c.body(null, 403);
    // SECONDFIRE: freefall-engine
    const cookies = c.req.header(SCREEN_VISITOR_HEADER);
    const visit = {
      path,
      use: typeof parsed.use === "string" ? (parsed.use as PilotScreenUse) : undefined,
      cookies,
      key: c.req.header(SCREEN_KEY_HEADER),
      signedIn,
    };
    const opened = await openPilotScreen(prisma, scope, visit, target.interactive);
    return opened ? c.json({ ...target, ...opened }) : c.body(null, 403);
  });
}
