import type { PrismaClient } from "@secondfire/db";
import { runAsTenant } from "@secondfire/db";
import type { Context } from "hono";
import * as z from "zod";
import type { PilotActor } from "../data-levels.js";
import { PilotPermissionError } from "../data-levels.js";
import { isJohnnyAccount } from "../runtime.js";
import {
  currentWebAliasAccess,
  webAliasCanonicalFullAccess,
  webAliasConfinesToDesignatedSpace,
} from "../web-alias-access.js";
import type { WorkspaceChanges } from "../workspace-changes.js";
import { pilotWorkspaceChanged } from "../workspace-changes.js";

export const chatPath = "/api/secondfire";
export const resourceId = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => !value.includes("\u0000"));
export const title = resourceId.trim().min(1);
export const uuid = z.uuid();
export const textBody = z
  .string()
  .trim()
  .min(1)
  .max(8000)
  .refine((value) => !value.includes("\u0000"));
export type ChatActor = PilotActor & { name: string };
export type ChatDependencies = {
  prisma: PrismaClient;
  origin: string;
  events?: WorkspaceChanges;
  sessionActor: (request: Request) => Promise<PilotActor | null>;
  sessionUser: (request: Request) => Promise<{ id: string; name: string } | null>;
};

export function pilotOriginAllowed(c: Context, expected: string) {
  const origin = c.req.header("origin");
  return (
    (!origin || origin === expected || origin === "rakazo://") &&
    (c.req.method === "GET" || !c.req.header("cookie") || origin === expected)
  );
}

export function chatRequest(deps: ChatDependencies, access: boolean | "bridge" = false) {
  return (handler: (c: Context, actor: ChatActor) => Promise<Response>) => async (c: Context) => {
    const webAlias = currentWebAliasAccess();
    const expectedOrigin = webAlias ? webAlias.origin : deps.origin;
    if (!pilotOriginAllowed(c, expectedOrigin))
      return c.json({ error: "Origine non ammessa." }, 403);
    const user = await deps.sessionUser(c.req.raw);
    if (webAlias && access === "bridge" && !webAliasCanonicalFullAccess(webAlias, user?.id)) {
      return c.json({ error: "Origine non ammessa." }, 403);
    }
    if (!user) return c.json({ error: "Accedi per continuare." }, 401);
    if (isJohnnyAccount(user.id) !== (access === "bridge")) found(undefined);
    const requestedSpace = resourceId.safeParse(c.req.header("x-rakazo-space-id"));
    if (webAlias) {
      const confined = webAliasConfinesToDesignatedSpace(webAlias);
      if (confined && requestedSpace.success && requestedSpace.data !== webAlias.spaceId) {
        return c.json({ error: "Spazio non ammesso su questo indirizzo." }, 403);
      }
      const actor = await deps.sessionActor(c.req.raw);
      if (!actor || !webAlias.allowedUserIds.has(actor.userId)) {
        return c.json({ error: "Accedi per continuare." }, 401);
      }
      if (confined && actor.spaceId !== webAlias.spaceId) {
        return c.json({ error: "Accedi per continuare." }, 401);
      }
      if (!confined && requestedSpace.success && actor.spaceId !== requestedSpace.data) {
        return c.json({ error: "Accedi per continuare." }, 401);
      }
      const response = await runAsTenant(actor, async () => {
        const chatParam = c.req.param("chat");
        if (chatParam !== undefined) {
          const parsedChat = uuid.safeParse(chatParam);
          if (!parsedChat.success) return c.json({ error: "Elemento non trovato." }, 404);
          const [room] = await deps.prisma.$queryRaw<{ id: string }[]>`
            SELECT id FROM secondfire_pilot_chats
            WHERE id = ${parsedChat.data}::uuid AND space_id = ${actor.spaceId}
          `;
          if (!room) return c.json({ error: "Elemento non trovato." }, 404);
        }
        return handler(c, { ...actor, name: user.name });
      });
      if (response.ok && c.req.method !== "GET") await pilotWorkspaceChanged(deps, actor.spaceId);
      return response;
    }
    const actor =
      access && requestedSpace.success
        ? { userId: user.id, spaceId: requestedSpace.data, name: user.name }
        : await deps.sessionActor(c.req.raw);
    if (!actor) return c.json({ error: "Accedi per continuare." }, 401);
    const response = await runAsTenant(actor, () => handler(c, { ...actor, name: user.name }));
    if (response.ok && c.req.method !== "GET") await pilotWorkspaceChanged(deps, actor.spaceId);
    return response;
  };
}

export async function parseBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const result = schema.safeParse(await c.req.json().catch(() => undefined));
  if (!result.success) throw new PilotPermissionError("BAD_REQUEST", "Richiesta non valida.");
  return result.data;
}

export function pathId(c: Context, key: string) {
  const result = uuid.safeParse(c.req.param(key));
  if (!result.success) throw new PilotPermissionError("NOT_FOUND", "Elemento non trovato.");
  return result.data;
}

export function found<T>(value: T | undefined): T {
  if (value === undefined) throw new PilotPermissionError("NOT_FOUND", "Elemento non trovato.");
  return value;
}
