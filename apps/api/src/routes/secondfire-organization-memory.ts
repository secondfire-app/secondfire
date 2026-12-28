import {
  arkbrainConsentSettings,
  changeArkbrainConsent,
  changeOrganizationMemory,
  organizationMemorySettings,
  organizationMemoryVisible,
} from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import { LeaseHeldError } from "@secondfire/db";
import { markExpectedFailure } from "@secondfire/logging/hono";
import { pilotEnabled } from "@secondfire/secondfire/runtime";
import type { Context, Hono } from "hono";
import * as z from "zod";
import { downloadSecondfireMemoryArchive } from "../account/secondfire-memory-archive.js";
import { clientErrorStatus } from "../client-error-status.js";
import type { RouterDeps } from "../router.js";

const path = "/api/secondfire/organization-memory";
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

const consentInput = z.object({ id: z.uuid(), grant: z.boolean() }).strict();

async function parseInput<T>(c: Context, schema: z.ZodType<T>, message: string) {
  try {
    return schema.parse(await c.req.json());
  } catch {
    throw new ClientError("BAD_REQUEST", message);
  }
}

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
      try {
        return await handler(c, actor);
      } catch (error) {
        if (error instanceof ClientError) {
          const status = clientErrorStatus(error.kind);
          if (status >= 500) markExpectedFailure();
          return c.json({ error: error.message, code: error.code, ...error.details }, status, {
            "Cache-Control": "private, no-store",
          });
        }
        throw error;
      }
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
  app.get(
    `${path}/consent`,
    authenticated(async (c, actor) =>
      c.json(await arkbrainConsentSettings(deps, actor), 200, {
        "Cache-Control": "private, no-store",
      }),
    ),
  );
  app.post(
    `${path}/consent`,
    authenticated(async (c, actor) => {
      const consent = await parseInput(c, consentInput, "Invalid memory consent.");
      await changeArkbrainConsent(deps, actor, consent, c.req.raw.signal);
      return c.json(await arkbrainConsentSettings(deps, actor), 200, {
        "Cache-Control": "private, no-store",
      });
    }),
  );
  for (const scope of ["organization", "person"] as const) {
    app.get(
      `${path}/archive/${scope}`,
      authenticated((c, actor) =>
        downloadSecondfireMemoryArchive(deps, actor, scope, c.req.raw.signal),
      ),
    );
  }
  app.post(
    path,
    authenticated(async (c, actor) => {
      const action = await parseInput(c, input, "Enter an Arkbrain address and key.");
      let outcome: Awaited<ReturnType<typeof changeOrganizationMemory>>;
      try {
        outcome = await changeOrganizationMemory(deps, actor, action);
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
