import { createHash, timingSafeEqual } from "node:crypto";
import { hasActiveComputerControl } from "@rakazo/adapters";
import { openScreenCapability, SCREEN_TARGET_ENDPOINT } from "@rakazo/core/node/screen-capability";
import type { PrismaClient } from "@rakazo/db";
import { assertKoalaComputerAudience, runAsSystem } from "@rakazo/db";
import type { Hono } from "hono";
import { requestBodyLimit } from "../http/request-body-limit.js";
import { koalaComputerScreenControl } from "../koala-access-computer.js";

export function mountScreenTarget(app: Hono, prisma: PrismaClient, secret: string) {
  app.post(SCREEN_TARGET_ENDPOINT, requestBodyLimit(16 * 1024), async (c) => {
    c.header("cache-control", "no-store");
    const supplied = Buffer.from(c.req.header("authorization") ?? "");
    const expected = Buffer.from(`Bearer ${secret}`);
    if (
      !secret ||
      supplied.length === 0 ||
      !timingSafeEqual(
        createHash("sha256").update(supplied).digest(),
        createHash("sha256").update(expected).digest(),
      )
    )
      return c.body(null, 403);
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object" || !("path" in body) || typeof body.path !== "string")
      return c.body(null, 403);
    const capability = openScreenCapability(body.path, secret);
    if (!capability) return c.body(null, 403);
    const { scope, target } = capability;
    // The sealed capability, not a session, names the bot and computer.
    const computer = await runAsSystem(
      "check the signed computer and the current human audience",
      async () => {
        if (scope.userId) {
          const disk = await prisma.computer.findFirst({
            where: {
              id: scope.computerId,
              koalaBase: {
                bots: {
                  some: {
                    id: scope.botId,
                    archivedAt: null,
                    screenGeneration: scope.botGeneration,
                  },
                },
              },
            },
          });
          if (!disk || !disk.koalaBaseId || (!scope.runId && disk.userId !== scope.userId))
            return null;
          if (
            scope.runId &&
            !(await prisma.run.findFirst({
              where: {
                id: scope.runId,
                spaceId: disk.spaceId,
                userId: scope.userId,
                botId: scope.botId,
                status: "waiting_takeover",
              },
              select: { id: true },
            }))
          )
            return null;
          const member = await prisma.spaceMember.findFirst({
            where: { spaceId: disk.spaceId, userId: scope.userId },
            select: { id: true },
          });
          if (!member) return null;
          try {
            const person = { spaceId: disk.spaceId, userId: scope.userId };
            await assertKoalaComputerAudience(
              prisma,
              { ...person, botId: scope.botId, runId: scope.runId },
              disk,
            );
            const mayControl = await koalaComputerScreenControl(
              prisma,
              person,
              scope.botId,
              target.interactive,
            );
            if (target.interactive && (!mayControl || disk.controlUserId !== scope.userId))
              return null;
          } catch {
            return null;
          }
          return disk;
        }
        const bot = await prisma.bot.findFirst({
          where: {
            id: scope.botId,
            computerId: scope.computerId,
            archivedAt: null,
            screenGeneration: scope.botGeneration,
          },
          select: {
            computer: {
              select: {
                screenGeneration: true,
                providerRef: true,
                state: true,
                controlHolder: true,
                controlLeaseId: true,
                controlBotId: true,
                controlLeaseExpiresAt: true,
                koalaQuarantined: true,
              },
            },
          },
        });
        return bot?.computer?.koalaQuarantined ? null : bot?.computer;
      },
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
    return c.json(target);
  });
}
