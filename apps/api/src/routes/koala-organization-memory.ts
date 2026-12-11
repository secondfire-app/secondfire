import {
  changeOrganizationMemory,
  organizationMemorySettings,
  organizationMemoryVisible,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { LeaseHeldError } from "@rakazo/db";
import { pilotEnabled } from "@rakazo/koala-pilot/runtime";
import type { Context, Hono } from "hono";
import * as z from "zod";
import type { RouterDeps } from "../router.js";

const path = "/api/koala-pilot/organization-memory";
const input = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("connect"),
      baseUrl: z.string().trim().max(2048),
      key: z.string().trim().min(1).max(512),
    })
    .strict(),
  z.object({ action: z.literal("disconnect"), confirm: z.literal("disconnect") }).strict(),
  z.object({ action: z.enum(["cancel", "restore"]) }).strict(),
  z.object({ action: z.enum(["enable", "return", "rotate"]) }).strict(),
]);

export function mountOrganizationMemory(
  app: Hono,
  deps: RouterDeps,
  sessionActor: (request: Request) => Promise<Actor | null>,
) {
  if (!pilotEnabled()) return;
  const authenticated =
    (handler: (c: Context, actor: Actor) => Promise<Response>) => async (c: Context) => {
      const origin = c.req.header("origin");
      if (origin && origin !== deps.env.webOrigin && origin !== "rakazo://")
        return c.body(null, 403);
      if (c.req.method !== "GET" && c.req.header("cookie") && origin !== deps.env.webOrigin)
        return c.body(null, 403);
      const actor = await sessionActor(c.req.raw);
      if (!actor) return c.body(null, 401);
      return handler(c, actor);
    };
  app.get(
    path,
    authenticated(async (c, actor) => c.json(await organizationMemorySettings(deps, actor))),
  );
  app.get(
    `${path}/visible`,
    authenticated(async (c, actor) =>
      c.json({
        enabled: await organizationMemoryVisible(deps.prisma, actor),
      }),
    ),
  );
  app.post(
    path,
    authenticated(async (c, actor) => {
      const result = input.safeParse(await c.req.json().catch(() => undefined));
      if (!result.success)
        throw new ClientError("BAD_REQUEST", "Enter an Arkbrain address and key.");
      let outcome: Awaited<ReturnType<typeof changeOrganizationMemory>>;
      try {
        outcome = await changeOrganizationMemory(deps, actor, result.data);
      } catch (error) {
        if (error instanceof ClientError) throw error;
        if (error instanceof LeaseHeldError)
          return c.json({ error: "Arkbrain synchronization is in progress." }, 409);
        return c.json({ error: "Arkbrain could not complete the request." }, 502);
      }
      await deps.events.publishOrganizationChange?.(
        (
          await deps.prisma.space.findUniqueOrThrow({
            where: { id: actor.spaceId },
            select: { organizationId: true },
          })
        ).organizationId,
      );
      return c.json({ ...(await organizationMemorySettings(deps, actor)), ...outcome });
    }),
  );
}
