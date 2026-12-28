import { getRouter, isProcedure, ORPCError, onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { NATIVE_DEVICE_HEADER } from "@secondfire/contracts";
import { databaseOutage } from "@secondfire/db";
import { enrichLogContext } from "@secondfire/logging";
// SECONDFIRE: web-alias-access
import {
  currentWebAliasAccess,
  isWebAliasPendingInviteProcedure,
  isWebAliasRpcProcedureAllowed,
  runWithWebAliasAccess,
  webAliasCanonicalFullAccess, // SECONDFIRE: web-alias-access
  webAliasConfinesToDesignatedSpace,
} from "@secondfire/secondfire/web-alias-access";
import type { Hono } from "hono";
import type { requestSessions } from "../auth/request-session.js";
import type { PendingAliasUser } from "../auth/secondfire-web-alias.js"; // SECONDFIRE: web-alias-access
import { isTrustedOrigin } from "../auth/trusted-origins.js";
import type { AppEnv } from "../env.js";
import type { createRouter } from "../router.js";
import {
  DATABASE_RETRY_AFTER_SECONDS,
  handleRpcError,
  requestHitDatabaseOutage,
} from "../rpc-errors.js";
import { clientBuildMiddleware, readDeployedWebBuild } from "./client-build.js";
import { rpcBodyLimit } from "./request-body-limit.js";

type StreamSession = { actor: { userId: string; spaceId: string }; spacePaused?: boolean };

export function streamStillAuthorized(
  previous: StreamSession,
  current: StreamSession | null,
  requestedSpace: string,
) {
  if (current?.actor.userId !== previous.actor.userId) return false;
  // The server can choose another live landing Space when the previous one pauses.
  // End the old subscription in either case, but let an implicit selection reconnect.
  if (current.actor.spaceId !== previous.actor.spaceId) {
    if (requestedSpace) return false;
    throw new ORPCError("SERVICE_UNAVAILABLE");
  }
  // A pause changes available topics. Retry with fresh subscriptions instead
  // of reporting a revoked session, which permanently stops followStream.
  if (current.spacePaused !== previous.spacePaused) throw new ORPCError("SERVICE_UNAVAILABLE");
  return true;
}

/** `/rpc/*`: every procedure, with the signed-in member it acts as. */
export function mountRpcRoute(
  app: Hono,
  router: ReturnType<typeof createRouter>,
  requestSession: ReturnType<typeof requestSessions>["requestSession"],
  env: Pick<AppEnv, "minimumClientBuilds" | "maxUploadSizeBytes"> &
    Parameters<typeof isTrustedOrigin>[1],
  readPendingAliasUser?: ReturnType<typeof requestSessions>["readPendingAliasUser"], // SECONDFIRE: web-alias-access
  readSession?: ReturnType<typeof requestSessions>["readSession"], // SECONDFIRE: web-push
) {
  const rpc = new RPCHandler(router, {
    clientInterceptors: [onError((error, { path, signal }) => handleRpcError(error, path, signal))],
  });
  app.use("/rpc/*", async (c, next) => {
    const procedure = c.req.path.slice("/rpc/".length);
    if (isProcedure(getRouter(router, procedure.split("/")))) {
      enrichLogContext({ "rpc.procedure": procedure });
    }
    await next();
  });
  app.use(
    "/rpc/*",
    clientBuildMiddleware({
      webBuild: readDeployedWebBuild(),
      minimums: env.minimumClientBuilds ?? {},
    }),
  );
  const limitRpcBody = rpcBodyLimit(env.maxUploadSizeBytes);
  // Coalesce simultaneous in-flight SSE auth rechecks for the same session and space selector
  // without caching past completion, so revocations are never delayed.
  const authRecheckInFlight = new Map<string, Promise<boolean>>();
  app.use("/rpc/*", async (c, next) => {
    if (crossSiteCookieRequest(c.req.raw, env)) {
      return c.json({ error: "Request origin is not allowed." }, 403);
    }
    // SECONDFIRE: web-alias-access
    const webAlias = currentWebAliasAccess();
    const confined = webAliasConfinesToDesignatedSpace(webAlias);
    const procedure = c.req.path.slice("/rpc/".length);
    const requestedSpaceHeader = c.req.header("x-rakazo-space-id") ?? "";
    if (confined && requestedSpaceHeader && requestedSpaceHeader !== webAlias.spaceId) {
      return c.json({ error: "This Space is not available on this address." }, 403);
    }
    // SECONDFIRE: web-push
    const checkingPush = procedure === "notifications/webPushOpen";
    const login = checkingPush ? await readSession?.(c.req.raw, true) : null;
    if (checkingPush && !login) return c.json({ error: "Unauthorized" }, 401); // SECONDFIRE: web-push
    const session = checkingPush ? null : await requestSession(c.req.raw);
    const actor = session?.actor ?? null;
    // SECONDFIRE: web-alias-access
    let pendingAliasUser: PendingAliasUser | undefined;
    if (webAlias) {
      // SECONDFIRE: web-alias-access
      const refuse = () => {
        const error = new ORPCError("FORBIDDEN", {
          message: "This action is not available on this address.",
        });
        return c.json({ json: error.toJSON() }, 403);
      };
      if (actor || login) {
        // SECONDFIRE: web-push
        if (
          !isWebAliasRpcProcedureAllowed(
            procedure,
            "member",
            webAliasCanonicalFullAccess(
              webAlias,
              actor?.userId ?? login?.user.id,
            ) /* SECONDFIRE: web-push */, // SECONDFIRE: web-alias-access
          )
        ) {
          return refuse();
        }
      } else if (isWebAliasPendingInviteProcedure(procedure)) {
        pendingAliasUser = (await readPendingAliasUser?.(c.req.raw)) ?? undefined;
      } else if (!isWebAliasRpcProcedureAllowed(procedure, "member")) {
        return refuse();
      }
    }
    const tooLarge = await limitRpcBody(
      c,
      actor !== null || pendingAliasUser !== undefined || !!login,
    ); // SECONDFIRE: web-push
    if (tooLarge) return tooLarge;
    if (actor) {
      enrichLogContext({ "user.id": actor.userId, "space.id": actor.spaceId });
    }
    const effectiveRequestedSpace = confined ? webAlias.spaceId : requestedSpaceHeader; // SECONDFIRE: web-alias-access
    const recheckKey =
      actor && session?.sessionId
        ? `${session.sessionId}:${effectiveRequestedSpace}:${actor.spaceId}:${session.spacePaused}`
        : undefined;
    const { matched, response } = await rpc.handle(c.req.raw, {
      prefix: "/rpc",
      context: {
        actor,
        pushLogin: login ? { userId: login.user.id, sessionId: login.session.id } : undefined, // SECONDFIRE: web-push
        pendingAliasUser, // SECONDFIRE: web-alias-access
        spacePaused: session?.spacePaused,
        userLabs: session?.userLabs,
        sessionId: session?.sessionId ?? pendingAliasUser?.sessionId,
        browserSessionCookie: c.req.header("authorization") ? undefined : c.req.header("cookie"),
        desktopDevice: desktopDeviceRequest(c.req.raw),
        nativeSessionId: nativeDeviceRequest(c.req.raw) ? session?.sessionId : undefined,
        signal: c.req.raw.signal,
        // Same user in the same space, so leaving the space also ends a stream.
        // A database failure rejects this check; only a missing membership is unauthorized.
        stillAuthorized: async () => {
          if (!actor) return false;
          if (recheckKey) {
            const inFlight = authRecheckInFlight.get(recheckKey);
            if (inFlight) return inFlight;
          }
          const check = (async () => {
            // SECONDFIRE: web-alias-access
            const current = await runWithWebAliasAccess(webAlias, () =>
              requestSession(c.req.raw, true, undefined, true),
            );
            return streamStillAuthorized(
              { actor, spacePaused: session?.spacePaused },
              current,
              effectiveRequestedSpace, // SECONDFIRE: web-alias-access
            );
          })();
          if (recheckKey) {
            authRecheckInFlight.set(recheckKey, check);
            const clear = () => {
              if (authRecheckInFlight.get(recheckKey) === check) {
                authRecheckInFlight.delete(recheckKey);
              }
            };
            check.then(clear, clear);
          }
          return check;
        },
      },
    });
    if (!matched) return next();
    const reply = c.newResponse(response.body, response);
    if (requestHitDatabaseOutage())
      reply.headers.set("Retry-After", String(DATABASE_RETRY_AFTER_SECONDS));
    // A signed-in request that went through reached the database, so any outage is over.
    else if (actor && reply.status < 500) databaseOutage.succeeded();
    return reply;
  });
}

/** Sends the browser's cookies and no bearer token, so another page may have started it. */
export function cookieAuthenticated(request: Request): boolean {
  if (!request.headers.has("cookie")) return false;
  return !request.headers.get("authorization")?.startsWith("Bearer ");
}

/**
 * A request from an app that can answer device requests on its own machine: the mobile app with
 * its bearer token, or the desktop app's page with its cookie. The device key each request
 * carries, not this check, is what ties a request to one running app.
 */
export function nativeDeviceRequest(request: Request): boolean {
  const bearer = request.headers.get("authorization")?.startsWith("Bearer ") === true;
  return bearer ? request.headers.get("origin") === "rakazo://" : desktopDeviceRequest(request);
}

function desktopDeviceRequest(request: Request) {
  return cookieAuthenticated(request) && request.headers.get(NATIVE_DEVICE_HEADER) === "1";
}

/**
 * SameSite=Lax still sends cookies on a form post from a sibling subdomain, and the RPC
 * handler reads form bodies as full input, so a cookie request must come from a trusted page.
 */
export function crossSiteCookieRequest(
  request: Request,
  env: Parameters<typeof isTrustedOrigin>[1],
): boolean {
  if (!cookieAuthenticated(request)) return false;
  const origin = request.headers.get("origin");
  return origin !== null && !isTrustedOrigin(origin, env);
}

/**
 * `crossSiteCookieRequest`, and also a GET that a navigation or an embedded element started on
 * another site. A browser sends no Origin on those, so the Fetch Metadata header says where the
 * request began: `cross-site` and `same-site` are refused unless a trusted page's Origin came with
 * the request. An untrusted Origin is already refused by `crossSiteCookieRequest`.
 */
export function crossSiteCookieGet(
  request: Request,
  env: Parameters<typeof isTrustedOrigin>[1],
): boolean {
  if (crossSiteCookieRequest(request, env)) return true;
  if (!cookieAuthenticated(request)) return false;
  const site = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  return (site === "cross-site" || site === "same-site") && request.headers.get("origin") === null;
}
