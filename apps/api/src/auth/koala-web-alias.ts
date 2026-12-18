import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { WebAliasAuthPolicy } from "@rakazo/auth";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { requireMembershipStatus } from "@rakazo/db";
import { pilotCanEnterSpace } from "@rakazo/koala-pilot/data-levels";
import { pilotEnabled } from "@rakazo/koala-pilot/runtime";
import type { WebAliasAccessConfig } from "@rakazo/koala-pilot/web-alias-access";
import {
  classifyWebAliasRequest,
  currentWebAliasAccess,
  currentWebAliasTransitionOrigin,
  hasWebAliasAdmission,
  isCanonicalNativeMobileRequest,
  isWebAliasAuthPathAllowed,
  isWebAliasHttpPathAllowed,
  isWebAliasOriginAllowed,
  loadWebAliasAccessConfig,
  resolveWebAliasRequest,
  runWithWebAliasAccess,
  runWithWebAliasTransitionOrigin,
  selectWebAliasSpace,
  webAliasCanonicalFullAccess,
  webAliasFullAccessHttpAllowed,
  webAliasFullAccessHttpPath,
  webAliasSessionMarkerId,
  webAliasSessionMarkerValue,
} from "@rakazo/koala-pilot/web-alias-access";
import type { MiddlewareHandler } from "hono";
import { socketPeer } from "../http/socket-peer.js";
import { actorFromMembership } from "./request-session.js";

export type TrustedProxyCheck = (peer: string | undefined) => Promise<boolean>;

export interface PendingAliasUser {
  userId: string;
  email: string;
  emailVerified: boolean;
  sessionId: string;
}

/**
 * Hono middleware that detects restricted web-alias requests using the trusted
 * proxy list, denies non-allowlisted HTTP surfaces and bearer tokens by default,
 * and binds the alias policy for downstream auth, RPC, and resource handlers.
 */
export function webAliasAccessMiddleware(
  config: WebAliasAccessConfig | null,
  isTrustedProxy: TrustedProxyCheck,
  readUserId?: (request: Request) => Promise<string | null>,
): MiddlewareHandler {
  if (!config) {
    return async (_c, next) => {
      await next();
    };
  }
  return async (c, next) => {
    const peer = socketPeer(c);
    // In-process test requests have no socket peer; real sockets must be in TRUSTED_PROXIES.
    const trustedProxy = peer === undefined ? true : await isTrustedProxy(peer);
    const { decision, transitionOrigin } = resolveWebAliasRequest(
      c.req.method,
      c.req.path,
      c.req.raw.headers,
      config,
      { trustedProxy, peer },
    );
    if (decision === "deny") {
      return c.json({ error: "Request host or origin is not allowed." }, 403);
    }
    if (decision === "transition") {
      await runWithWebAliasTransitionOrigin(transitionOrigin ?? null, () => next());
      return;
    }
    if (decision !== "restricted") {
      await next();
      return;
    }
    if (c.req.method.toUpperCase() !== "OPTIONS") {
      if (
        c.req.header("authorization")?.trim() &&
        !isCanonicalNativeMobileRequest(c.req.raw.headers, config)
      ) {
        return c.json({ error: "Bearer authentication is not available on this address." }, 403);
      }
      if (!isWebAliasOriginAllowed(c.req.method, c.req.raw.headers, config, c.req.path)) {
        return c.json({ error: "Request origin is not allowed." }, 403);
      }
      if (!isWebAliasHttpPathAllowed(c.req.method, c.req.path, config)) {
        const credential = Boolean(
          c.req.header("cookie")?.trim() || c.req.header("authorization")?.trim(),
        );
        const userId =
          readUserId && credential && webAliasFullAccessHttpPath(c.req.method, c.req.path)
            ? await runWithWebAliasAccess(config, () => readUserId(c.req.raw))
            : null;
        if (!webAliasFullAccessHttpAllowed(config, c.req.method, c.req.path, userId)) {
          return c.json({ error: "This surface is not available on this address." }, 403);
        }
      }
    }
    await runWithWebAliasAccess(config, () => next());
  };
}

/** Adapter passed into `createAuth` so Better Auth enforces the same alias policy. */
export function createWebAliasAuthPolicy(prisma: PrismaClient): WebAliasAuthPolicy {
  return {
    current: () => currentWebAliasAccess(),
    currentTransitionOrigin: () => currentWebAliasTransitionOrigin(),
    isAuthPathAllowed: (path, config, userId) => isWebAliasAuthPathAllowed(path, config, userId),
    admitsListedAccount: (userId) => webAliasCanonicalFullAccess(currentWebAliasAccess(), userId),
    sessionMarkerId: webAliasSessionMarkerId,
    sessionMarkerValue: (config, userId) => webAliasSessionMarkerValue(config, userId),
    isUserAdmitted: (user, config) => hasWebAliasAdmission(prisma, user, config),
  };
}

/**
 * Resolves a signed-in session under the active web-alias policy:
 * - Rejects Bearer auth and any user outside `allowedUserIds`
 * - On a secondary alias, rejects any explicit Space other than `alias.spaceId`
 *   and binds that designated Space
 * - On the canonical apex, binds the requested Space when the account may enter it,
 *   otherwise the designated Space when it may enter that, otherwise the
 *   lexicographically first Space it may enter
 * - Reuses `pilotCanEnterSpace` when pilot mode is active
 */
export async function resolveWebAliasSession(
  prisma: PrismaClient,
  request: Request,
  session: {
    user: { id: string; email: string };
    session: { id: string; activeOrganizationId?: string | null };
  },
  requestedSpaceId: string | null | undefined,
  alias: WebAliasAccessConfig,
): Promise<{ actor: Actor; spacePaused?: boolean } | null> {
  if (
    request.headers.get("authorization")?.trim() &&
    !isCanonicalNativeMobileRequest(request.headers, alias)
  ) {
    return null;
  }
  if (!alias.allowedUserIds.has(session.user.id)) return null;
  const canonical = alias.isCanonicalOrigin === true;

  const marker = await prisma.verification.findFirst({
    where: {
      identifier: webAliasSessionMarkerId(session.session.id),
      value: webAliasSessionMarkerValue(alias, session.user.id),
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  if (!marker) return null;

  const choice = await selectWebAliasSpace(prisma, session.user.id, alias, requestedSpaceId);
  if (!choice.spaceId) return null;
  const boundSpaceId = choice.spaceId;

  const membership = await actorFromMembership(
    requireMembershipStatus(prisma, session.user, boundSpaceId, session.session),
  );
  if (!membership) return null;

  const bound = await prisma.spaceMember.findFirst({
    where: canonical
      ? {
          userId: session.user.id,
          spaceId: membership.actor.spaceId,
          space: { deletingAt: null },
        }
      : {
          userId: session.user.id,
          spaceId: alias.spaceId,
          organizationId: alias.organizationId,
          space: { deletingAt: null },
        },
    select: { id: true },
  });
  if (!bound) return null;

  if (pilotEnabled() && !(await pilotCanEnterSpace(prisma, membership.actor))) {
    return null;
  }

  return membership;
}

/**
 * Extracts a pending-invite-only principal on the alias when an allowed user has
 * authenticated before being added to the designated Space.
 */
export function resolveWebAliasPendingInviteUser(
  request: Request,
  session: {
    user: { id: string; email: string; emailVerified?: boolean | null };
    session: { id: string };
  } | null,
  alias: WebAliasAccessConfig,
): PendingAliasUser | null {
  if (!session?.user) return null;
  if (
    request.headers.get("authorization")?.trim() &&
    !isCanonicalNativeMobileRequest(request.headers, alias)
  ) {
    return null;
  }
  if (!alias.allowedUserIds.has(session.user.id)) return null;
  return {
    userId: session.user.id,
    email: session.user.email,
    emailVerified: session.user.emailVerified === true,
    sessionId: session.session.id,
  };
}

type UpgradeListener = (request: IncomingMessage, socket: Duplex, head: Buffer) => void;

function headerText(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.join(";");
  return value ?? "";
}

function upgradeHasCredential(request: IncomingMessage): boolean {
  return Boolean(
    headerText(request.headers.cookie).trim() || headerText(request.headers.authorization).trim(),
  );
}

function upgradeRequest(request: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    }
  }
  const host = headers.get("host") ?? "localhost";
  const path = request.url?.startsWith("/") ? request.url : "/";
  return new Request(`http://${host}${path}`, { headers });
}

/**
 * Denies WebSocket upgrades on the restricted alias.
 * A listed canonical account is admitted, then the upgrade handler applies Space permissions.
 * Every other restricted upgrade is refused. Anonymous upgrades are refused before session lookup.
 */
export function wrapUpgradeWithWebAliasDeny(
  handleUpgrade: UpgradeListener | undefined,
  config: WebAliasAccessConfig | null,
  isTrustedProxy: TrustedProxyCheck,
  readUserId?: (request: Request) => Promise<string | null>,
): UpgradeListener | undefined {
  if (!handleUpgrade || !config) return handleUpgrade;
  const refuse = (socket: Duplex) => {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    socket.destroy();
  };
  return (request, socket, head) => {
    const peer = request.socket?.remoteAddress;
    void isTrustedProxy(peer)
      .then(async (trustedProxy) => {
        const decision = classifyWebAliasRequest("UPGRADE", "/", request.headers, config, {
          trustedProxy,
          peer,
        });
        if (decision === "deny") {
          refuse(socket);
          return;
        }
        if (decision !== "restricted") {
          handleUpgrade(request, socket, head);
          return;
        }
        if (config.isCanonicalOrigin !== true || !readUserId || !upgradeHasCredential(request)) {
          refuse(socket);
          return;
        }
        const userId = await runWithWebAliasAccess(config, () =>
          readUserId(upgradeRequest(request)),
        );
        if (!webAliasCanonicalFullAccess(config, userId)) {
          refuse(socket);
          return;
        }
        runWithWebAliasAccess(config, () => {
          handleUpgrade(request, socket, head);
        });
      })
      .catch(() => {
        refuse(socket);
      });
  };
}

export { loadWebAliasAccessConfig };
