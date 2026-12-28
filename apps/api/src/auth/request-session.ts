// SECONDFIRE: guests

import { createRouterClient } from "@orpc/server";
import type { AgentRuntime } from "@secondfire/adapter-kit";
import { organizationDocuments, wakeRun } from "@secondfire/adapters";
import type { Auth } from "@secondfire/auth";
import type { Actor } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import {
  IsolationError,
  requireMembershipStatus,
  SpacePausedError,
  spacePaused,
} from "@secondfire/db";
import { enrichLogContext, warnExpectedFailure } from "@secondfire/logging";
// SECONDFIRE: guests
import { PilotPermissionError, pilotCanEnterSpace } from "@secondfire/secondfire/data-levels";
import { mountPilotPermissions } from "@secondfire/secondfire/permissions-routes";
import { isJohnnyAccount } from "@secondfire/secondfire/runtime";
import { currentWebAliasAccess } from "@secondfire/secondfire/web-alias-access"; // SECONDFIRE: web-alias-access
import type { Hono, MiddlewareHandler } from "hono";
import { mountVoiceStop } from "../calls/secondfire-voice-stop.js"; // SECONDFIRE: continuous-voice
import { noStore } from "../http/no-store.js";
// SECONDFIRE: guests
import type { createRouter, RouterDeps } from "../router.js";
import { mountOrganizationMemory } from "../routes/secondfire-organization-memory.js"; // SECONDFIRE: memory
import { mountChatSendQueue } from "../threads/secondfire-chat-send-queue-routes.js"; // SECONDFIRE: chat-send-queue
import {
  DeviceSignIn,
  resolveWebAliasPendingInviteUser,
  resolveWebAliasSession,
} from "./secondfire-web-alias.js"; // SECONDFIRE: web-alias-access

export function preventSessionResponseCaching(app: Hono) {
  for (const path of ["/api/auth/*", "/rpc/*"]) {
    app.use(path, noStore);
  }
}

/**
 * No membership is no actor, which the RPC layer answers as 401. A database
 * failure, including the deployment-settings lookup, must stay a server error
 * so a blip does not look like a rejected session.
 */
export async function actorFromMembership<T>(membership: Promise<T>): Promise<T | null> {
  try {
    return await membership;
  } catch (error) {
    if (error instanceof IsolationError) return null;
    throw error;
  }
}

/** Who sent a request: its session, and the member it acts as in the Space it names. */
export function requestSessions({ auth, prisma }: { auth: Auth; prisma: PrismaClient }) {
  // Reading a session here can renew it. The browser must get the renewed cookie too,
  // or it keeps the one from sign-in and is signed out when that one expires.
  const renewedSessionCookies = new WeakMap<Request, string[]>();
  // SECONDFIRE: web-alias-access
  // The alias gate and the route share one resolution, including refresh.
  const aliasSessionByRequest = new WeakMap<Request, Map<string, Promise<unknown>>>();
  const readSession = async (request: Request, disableRefresh = false) => {
    const { headers, response } = await auth.api.getSession({
      headers: request.headers,
      returnHeaders: true,
      query: { disableRefresh },
    });
    // A native client signs in with a bearer token and keeps no cookie.
    const incomingCookieNames = new Set(
      (request.headers.get("cookie") ?? "").split(";").map((cookie) => cookie.trim().split("=")[0]),
    );
    const cookies = headers
      .getSetCookie()
      .filter((cookie) => incomingCookieNames.has(cookie.split("=")[0]));
    if (cookies.length > 0) renewedSessionCookies.set(request, cookies);
    return response;
  };
  const sendRenewedCookies: MiddlewareHandler = async (c, next) => {
    const request = c.req.raw;
    await next();
    for (const cookie of renewedSessionCookies.get(request) ??
      renewedSessionCookies.get(c.req.raw) ??
      []) {
      c.header("set-cookie", cookie, { append: true });
    }
  };
  const resolveRequestSession = async (
    // SECONDFIRE: web-alias-access
    request: Request,
    disableRefresh = false,
    spaceId: string | null, // SECONDFIRE: web-alias-access
  ) => {
    // The bearer plugin turns a signed `Authorization: Bearer` into the session cookie.
    // SECONDFIRE: web-alias-access
    const session =
      request instanceof DeviceSignIn
        ? await request.read(prisma)
        : await readSession(request, disableRefresh);
    if (!session?.user) return null;
    // SECONDFIRE: johnny
    if (isJohnnyAccount(session.user.id))
      throw new PilotPermissionError("NOT_FOUND", "Elemento non trovato.");
    // A background request may outlive the browser account that started it.
    const expectedUserId = request.headers.get("x-rakazo-expected-user-id");
    if (expectedUserId !== null && expectedUserId !== session.user.id) return null;
    // SECONDFIRE: web-alias-access
    const webAlias = currentWebAliasAccess();
    const membership = webAlias
      ? await resolveWebAliasSession(prisma, request, session, spaceId, webAlias)
      : await actorFromMembership(
          requireMembershipStatus(prisma, session.user, spaceId, session.session),
        );
    // SECONDFIRE: guests
    if (membership && !webAlias && !(await pilotCanEnterSpace(prisma, membership.actor)))
      return null;
    const rawLabs = (session.user as { labs?: unknown }).labs;
    const userLabs = Array.isArray(rawLabs) ? (rawLabs as string[]) : undefined;
    return (
      membership && {
        actor: membership.actor,
        sessionId: session.session.id,
        spacePaused: membership.spacePaused,
        userLabs,
      }
    );
  };
  // SECONDFIRE: web-alias-access
  const requestSession = (
    request: Request,
    disableRefresh = false,
    spaceId = request.headers.get("x-rakazo-space-id"),
    fresh = false, // SECONDFIRE: web-alias-access
  ) => {
    // A stream recheck must see sign-out, revocation, removal, and pause.
    // The cache stays for one request that reads the session twice.
    if (fresh) return resolveRequestSession(request, disableRefresh, spaceId);
    const key = `${disableRefresh ? "1" : "0"}\0${spaceId ?? ""}`;
    let bucket = aliasSessionByRequest.get(request);
    if (!bucket) {
      bucket = new Map();
      aliasSessionByRequest.set(request, bucket);
    }
    const cached = bucket.get(key);
    if (cached) return cached as ReturnType<typeof resolveRequestSession>;
    const pending = resolveRequestSession(request, disableRefresh, spaceId);
    bucket.set(key, pending);
    return pending;
  };
  /**
   * Adds a member to the request's log context and answers its actor, or null for no member,
   * which is a 401. A paused Space answers 403, as its RPC procedures do.
   */
  const admit = async (member: { actor: Actor; spacePaused?: boolean } | null) => {
    if (!member) return null;
    const { actor } = member;
    enrichLogContext({ "user.id": actor.userId, "space.id": actor.spaceId });
    if (member.spacePaused ?? (await spacePaused(prisma, actor.spaceId))) {
      const refusal = new SpacePausedError();
      warnExpectedFailure("session refused: space paused", refusal);
      throw refusal;
    }
    return actor;
  };
  /**
   * The signed-in member. A request the browser makes itself carries no Space header, so its
   * route may name the Space instead.
   */
  const sessionActor = async (request: Request, spaceId?: string | null) =>
    admit(await requestSession(request, false, spaceId ?? undefined));
  // SECONDFIRE: web-alias-access
  const readPendingAliasUser = async (request: Request) => {
    const webAlias = currentWebAliasAccess();
    if (!webAlias) return null;
    const session = await readSession(request, true);
    return resolveWebAliasPendingInviteUser(request, session, webAlias);
  };
  return {
    readSession,
    sendRenewedCookies,
    requestSession,
    sessionActor,
    admit,
    readPendingAliasUser, // SECONDFIRE: web-alias-access
  };
}

// SECONDFIRE: install
export function mountPilot(
  app: Hono,
  deps: RouterDeps,
  router: ReturnType<typeof createRouter>,
  {
    sessionActor,
    requestSession,
    readSession,
  }: Omit<ReturnType<typeof requestSessions>, "sendRenewedCookies">,
  runtime: AgentRuntime,
  chatQueue: Parameters<typeof mountChatSendQueue>[4], // SECONDFIRE: chat-send-queue
) {
  mountVoiceStop(app, deps); // SECONDFIRE: continuous-voice
  mountPilotPermissions(app, {
    ...deps,
    origin: deps.env.webOrigin,
    organizationDocuments: organizationDocuments(deps.prisma, deps.secrets), // SECONDFIRE: memory
    runtime,
    sessionActor,
    sessionUser: async (request) => (await readSession(request))?.user ?? null,
    requestSession,
    wakeJohnnyRun: (id) => wakeRun(deps.jobs, id),
    startWork: async (actor, botId, text, signal, clientNonce) => {
      const client = createRouterClient(router, { context: { actor, signal } });
      const { runId = "" } = await client.threads.send({ botId, text, clientNonce });
      return { runId };
    },
  });
  mountOrganizationMemory(app, deps, sessionActor); // SECONDFIRE: memory
  mountChatSendQueue(app, deps, router, sessionActor, chatQueue); // SECONDFIRE: chat-send-queue
}
