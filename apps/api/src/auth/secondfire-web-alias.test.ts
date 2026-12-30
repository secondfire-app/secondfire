import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { ORPCError, onError, os } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor } from "@secondfire/contracts";
import { BOT_AVATAR_FILE_PATH, CHAT_QUEUE_PATH, PAGE_APP_API_PATH } from "@secondfire/contracts";
import { openScreenCapability } from "@secondfire/core/node/screen-capability";
import type { PrismaClient } from "@secondfire/db";
import type { WebAliasAccessConfig } from "@secondfire/secondfire/web-alias-access";
import {
  assertWebAliasRpcInputAllowed,
  currentWebAliasAccess,
  runWithWebAliasAccess,
  webAliasSessionMarkerId,
  webAliasSessionMarkerValue,
} from "@secondfire/secondfire/web-alias-access";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { mountBotAvatarFiles } from "../bots/bot-avatar-file.js";
import { mountPageAppRoutes } from "../content/page-app-routes.js";
import { mountPageWebApp } from "../content/page-web-app.js";
import { mountRpcRoute } from "../http/rpc-route.js";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { createRouter as buildRouter } from "../router-test-support.js";
import { handleRpcError } from "../rpc-errors.js";
import { monitoringRoutes } from "../telemetry/monitoring.js";
import { mountAuthCapabilities } from "./auth-capabilities.js";
import { requestSessions } from "./request-session.js";
import {
  createWebAliasAuthPolicy,
  resolveWebAliasPendingInviteUser,
  resolveWebAliasSession,
  webAliasAccessMiddleware,
  wrapUpgradeWithWebAliasDeny,
} from "./secondfire-web-alias.js";

const ALIAS_CONFIG: WebAliasAccessConfig = {
  origin: "https://alias.example.test",
  host: "alias.example.test",
  organizationId: "org_alias_test",
  spaceId: "space_alias_test",
  allowedUserIds: new Set(["user_owner_test", "user_invitee_test"]),
};

const ENV = {
  webOrigin: "https://canonical.example.test",
  apiUrl: "https://canonical.example.test",
  authUrl: "https://canonical.example.test",
  extraAuthOrigins: ["https://alias.example.test"],
  nodeEnv: "production",
  passwordAuth: true,
  maxUploadSizeBytes: 1024 * 1024,
  minimumClientBuilds: {},
  passkeyAppleAppIds: [],
  passkeyAndroidCertFingerprints: [],
};

afterEach(() => {
  vi.unstubAllEnvs();
});

function createMultiSpaceFixture(config: WebAliasAccessConfig = ALIAS_CONFIG) {
  const memberships = new Map<string, Set<string>>([
    ["user_owner_test", new Set([config.spaceId, "space_other_test"])],
    ["user_third_test", new Set([config.spaceId, "space_other_test"])],
    ["user_invitee_test", new Set()],
  ]);
  const spaceOrgs = new Map<string, string>([
    [config.spaceId, config.organizationId],
    ["space_other_test", "org_other_test"],
  ]);
  const aliasSessionMarkers = new Map<string, { value: string; expiresAt: Date }>([
    [
      webAliasSessionMarkerId("sess_user_owner_test"),
      {
        value: webAliasSessionMarkerValue(config, "user_owner_test"),
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    ],
    [
      webAliasSessionMarkerId("sess_user_invitee_test"),
      {
        value: webAliasSessionMarkerValue(config, "user_invitee_test"),
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    ],
  ]);
  let pilotVisible = true;
  let sessionExpired = false;

  const prisma = {
    verification: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { identifier: string; value: string; expiresAt?: { gt: Date } };
        }) => {
          const stored = aliasSessionMarkers.get(where.identifier);
          if (!stored || stored.value !== where.value) return null;
          if (where.expiresAt?.gt && !(stored.expiresAt > where.expiresAt.gt)) return null;
          return { id: `ver_${where.identifier}` };
        },
      ),
    },
    spaceMember: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const userId = where.userId as string;
        const spaceId = where.spaceId as string | undefined;
        const orgId = where.organizationId as string | undefined;
        const userSpaces = memberships.get(userId) ?? new Set<string>();
        const target = spaceId
          ? userSpaces.has(spaceId)
            ? spaceId
            : undefined
          : [...userSpaces][0];
        if (!target) return null;
        if (orgId && spaceOrgs.get(target) !== orgId) return null;
        return { id: `sm_${userId}_${target}`, spaceId: target, space: { pausedAt: null } };
      }),
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const userId = where.userId as string;
        const spaceId = where.spaceId as string | undefined;
        const orgId = where.organizationId as string | undefined;
        const userSpaces = memberships.get(userId) ?? new Set<string>();
        return [...userSpaces]
          .filter((id) => (!spaceId || id === spaceId) && (!orgId || spaceOrgs.get(id) === orgId))
          .map((id) => ({
            id: `sm_${userId}_${id}`,
            spaceId: id,
            organizationId: spaceOrgs.get(id),
            space: { pausedAt: null },
          }));
      }),
    },
    invitation: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (
          where.organizationId === config.organizationId &&
          where.email === "user_invitee_test@example.test" &&
          where.status === "pending"
        ) {
          return { id: "inv_designated_1" };
        }
        return null;
      }),
    },
    bot: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const spaceId = where.spaceId as string;
        const spaceWhere = where.space as { organizationId?: string } | undefined;
        if (spaceWhere?.organizationId && spaceOrgs.get(spaceId) !== spaceWhere.organizationId) {
          return null;
        }
        return { color: "data:image/png;base64,iVBORw0KGgo=" };
      }),
    },
    page: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.id === "page_alias_1" && where.spaceId === "space_alias_test") {
          return { id: "page_alias_1", title: "Alias Page", currentVersion: 1 };
        }
        return null;
      }),
    },
    $queryRaw: vi.fn(async () => [{ visible: pilotVisible }]),
  };

  return {
    prisma,
    memberships,
    aliasSessionMarkers,
    setPilotVisible: (value: boolean) => {
      pilotVisible = value;
    },
    setSessionExpired: (value: boolean) => {
      sessionExpired = value;
    },
    isSessionExpired: () => sessionExpired,
  };
}

describe("web-alias-access HTTP middleware, auth policy, RPC, SSE stillAuthorized, direct resources, and canonical equivalence", () => {
  it("enforces default-deny HTTP surfaces, fail-closed Origin/CSRF, async queue exclusion, and Bearer rejection on alias while keeping canonical intact", async () => {
    const app = new Hono();
    app.use(
      "*",
      webAliasAccessMiddleware(ALIAS_CONFIG, async () => true),
    );
    mountAuthCapabilities(app, {
      env: ENV as never,
      auth: {
        registrationOpen: () => true,
        ssoAvailability: () => "available",
        emailCodeSignIn: true,
        passkeyRpId: "canonical.example.test",
      } as never,
      email: {} as never,
      billing: undefined,
      prisma: {} as never,
    });
    app.route("/", monitoringRoutes(undefined));
    app.get("/api/shared-pages/:token", (c) => c.json({ ok: true }));
    app.get("/api/account/export", (c) => c.json({ ok: true }));
    app.post("/api/v1/bots/:botId/tasks", (c) => c.json({ ok: true }));
    app.post("/api/user-devices/pair", (c) => c.json({ ok: true }));
    app.post("/api/webhooks/:id", (c) => c.json({ ok: true }));
    app.get(CHAT_QUEUE_PATH, (c) => c.json({ ok: true }));

    const aliasHeaders = {
      "x-forwarded-host": "alias.example.test",
      host: "api:3001",
      origin: "https://alias.example.test",
    };
    const canonicalHeaders = {
      "x-forwarded-host": "canonical.example.test",
      host: "api:3001",
      origin: "https://canonical.example.test",
    };

    // Capabilities on alias: password only, nativePasskeys object with ios/android false
    const aliasCap = await app.request("/api/auth/capabilities", {
      headers: { "x-forwarded-host": "alias.example.test", host: "api:3001" },
    });
    expect(aliasCap.status).toBe(200);
    await expect(aliasCap.json()).resolves.toMatchObject({
      passwordAuth: true,
      emailCode: false,
      registrationOpen: false,
      passkeyRpId: null,
      nativePasskeys: { ios: false, android: false },
      providers: [],
    });

    // Capabilities on canonical: unchanged
    const canonicalCap = await app.request("/api/auth/capabilities", {
      headers: { "x-forwarded-host": "canonical.example.test", host: "api:3001" },
    });
    expect(canonicalCap.status).toBe(200);
    await expect(canonicalCap.json()).resolves.toMatchObject({
      passwordAuth: true,
      emailCode: true,
      passkeyRpId: "canonical.example.test",
    });

    // The desktop app reads this without an Origin, and stops asking once it is answered.
    const monitoring = await app.request("/api/monitoring/config", {
      headers: { "x-forwarded-host": "alias.example.test", host: "api:3001" },
    });
    expect(monitoring.status).toBe(200);
    await expect(monitoring.json()).resolves.toEqual({ dsn: null });

    // Excluded surfaces (including async chat queue) denied on alias, open on canonical
    for (const [method, path] of [
      ["GET", "/api/shared-pages/tok_1"],
      ["GET", "/api/account/export"],
      ["POST", "/api/v1/bots/bot_1/tasks"],
      ["POST", "/api/user-devices/pair"],
      ["POST", "/api/webhooks/hook_1"],
      ["GET", CHAT_QUEUE_PATH],
    ] as const) {
      const aliasRes = await app.request(path, { method, headers: aliasHeaders });
      expect(aliasRes.status, `${method} ${path} on alias`).toBe(403);
      const canonicalRes = await app.request(path, { method, headers: canonicalHeaders });
      expect(canonicalRes.status, `${method} ${path} on canonical`).toBe(200);
    }

    // Mutating alias request without Origin -> 403 fail-closed
    const noOriginPost = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { "x-forwarded-host": "alias.example.test", host: "api:3001" },
    });
    expect(noOriginPost.status).toBe(403);

    // Ambiguous multi-host X-Forwarded-Host -> 403 fail-closed
    const ambiguousForwarded = await app.request("/api/auth/capabilities", {
      headers: {
        "x-forwarded-host": "canonical.example.test, alias.example.test",
        host: "api:3001",
      },
    });
    expect(ambiguousForwarded.status).toBe(403);

    // Ambiguous Sec-Fetch-Site on cookie-bearing GET -> 403 fail-closed
    const ambiguousSite = await app.request("/api/auth/get-session", {
      headers: {
        "x-forwarded-host": "alias.example.test",
        host: "api:3001",
        cookie: "uid=user_owner_test",
        "sec-fetch-site": "cross-site",
      },
    });
    expect(ambiguousSite.status).toBe(403);

    // Bearer tokens rejected on alias
    const bearerRes = await app.request("/api/auth/capabilities", {
      headers: { ...aliasHeaders, authorization: "Bearer some-token" },
    });
    expect(bearerRes.status).toBe(403);
  });

  it("rejects pre-existing sessions of allowed users on alias while keeping them valid on canonical, and enforces revocation on get-session/SSE/RPC", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const fixture = createMultiSpaceFixture();
    let capturedStillAuthorized: (() => Promise<boolean>) | undefined;
    let capturedPendingActor: unknown = "unset";

    const app = new Hono();
    app.use(
      "*",
      webAliasAccessMiddleware(ALIAS_CONFIG, async () => true),
    );

    const parseCookie = (request: Request) => {
      const raw = request.headers.get("cookie") ?? "";
      const [uidPart = "", sidPart = ""] = raw.split(";").map((part) => part.trim());
      const userId = uidPart.replace("uid=", "");
      const sessionId = sidPart ? sidPart.replace("sid=", "") : `sess_${userId}`;
      return userId ? { userId, sessionId } : null;
    };

    const requestSession = async (request: Request) => {
      if (fixture.isSessionExpired()) return null;
      const parsed = parseCookie(request);
      if (!parsed) return null;
      const session = {
        user: { id: parsed.userId, email: `${parsed.userId}@example.test`, emailVerified: true },
        session: { id: parsed.sessionId },
      };
      const alias = currentWebAliasAccess();
      const requestedSpace = request.headers.get("x-rakazo-space-id");
      if (alias) {
        const resolved = await resolveWebAliasSession(
          fixture.prisma as never,
          request,
          session,
          requestedSpace,
          alias,
        );
        return resolved
          ? { actor: resolved.actor, sessionId: session.session.id, spacePaused: false }
          : null;
      }
      const userSpaces = fixture.memberships.get(parsed.userId) ?? new Set<string>();
      const chosen = requestedSpace
        ? userSpaces.has(requestedSpace)
          ? requestedSpace
          : null
        : ([...userSpaces][0] ?? null);
      if (!chosen) return null;
      return {
        actor: {
          userId: parsed.userId,
          spaceId: chosen,
          email: session.user.email,
          isDeploymentOwner: false,
        },
        sessionId: session.session.id,
        spacePaused: false,
      };
    };

    const readPendingAliasUser = async (request: Request) => {
      if (fixture.isSessionExpired()) return null;
      const alias = currentWebAliasAccess();
      if (!alias) return null;
      const parsed = parseCookie(request);
      if (!parsed) return null;
      const marker = await fixture.prisma.verification.findFirst({
        where: {
          identifier: webAliasSessionMarkerId(parsed.sessionId),
          value: webAliasSessionMarkerValue(alias, parsed.userId),
        },
      });
      if (!marker) return null;
      return resolveWebAliasPendingInviteUser(
        request,
        {
          user: { id: parsed.userId, email: `${parsed.userId}@example.test`, emailVerified: true },
          session: { id: parsed.sessionId },
        },
        alias,
      );
    };

    const base = os.$context<{
      actor: { userId: string; spaceId: string } | null;
      pendingAliasUser?: { userId: string };
      stillAuthorized?: () => Promise<boolean>;
    }>();
    const miniRouter = base.router({
      bootstrap: base
        .input(z.object({ spaceId: z.string().optional() }).optional())
        .handler(({ context, input }) => {
          const alias = currentWebAliasAccess();
          if (alias) assertWebAliasRpcInputAllowed(input, alias);
          if (!context.actor) throw new ORPCError("UNAUTHORIZED");
          capturedStillAuthorized = context.stillAuthorized;
          return { spaceId: context.actor.spaceId };
        }),
      export: {
        accountToken: base.handler(({ context }) => {
          if (!context.actor) throw new ORPCError("UNAUTHORIZED");
          return { token: "tok" };
        }),
      },
      spaces: {
        create: base.input(z.object({ name: z.string() })).handler(({ context }) => {
          if (!context.actor) throw new ORPCError("UNAUTHORIZED");
          return { ok: true };
        }),
      },
      organizations: {
        invitations: {
          preview: base.input(z.object({ invitationId: z.string() })).handler(({ context }) => {
            capturedPendingActor = context.actor;
            const userId = context.actor?.userId ?? context.pendingAliasUser?.userId;
            if (!userId) throw new ORPCError("UNAUTHORIZED");
            return { ok: true, userId };
          }),
        },
      },
    });

    mountRpcRoute(app, miniRouter as never, requestSession as never, ENV, readPendingAliasUser);

    const aliasOrigin = {
      "x-forwarded-host": "alias.example.test",
      host: "api:3001",
      origin: "https://alias.example.test",
      "content-type": "application/json",
    };
    const canonicalOrigin = {
      "x-forwarded-host": "canonical.example.test",
      host: "api:3001",
      origin: "https://canonical.example.test",
      "content-type": "application/json",
    };

    // 1. Pre-existing / canonical session of ALLOWED owner (no alias marker) -> rejected on alias, valid on canonical!
    const preExistingOnAlias = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_owner_test; sid=sess_preexisting" },
      body: JSON.stringify({ json: {} }),
    });
    expect(preExistingOnAlias.status).toBe(401);

    const preExistingOnCanonical = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...canonicalOrigin,
        cookie: "uid=user_owner_test; sid=sess_preexisting",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(preExistingOnCanonical.status).toBe(200);
    await expect(preExistingOnCanonical.json()).resolves.toEqual({
      json: { spaceId: "space_other_test" },
    });

    // 2. Alias-issued session of multi-space owner gets ONLY space_alias_test
    const aliasBoot = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_owner_test" },
      body: JSON.stringify({ json: {} }),
    });
    expect(aliasBoot.status).toBe(200);
    await expect(aliasBoot.json()).resolves.toEqual({ json: { spaceId: "space_alias_test" } });

    // 3. Explicit RPC allowlist denies export/* and spaces/create by default
    const aliasExport = await app.request("/rpc/export/accountToken", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_owner_test" },
      body: JSON.stringify({ json: {} }),
    });
    expect(aliasExport.status).toBe(403);

    const aliasCreateSpace = await app.request("/rpc/spaces/create", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_owner_test" },
      body: JSON.stringify({ json: { name: "New" } }),
    });
    expect(aliasCreateSpace.status).toBe(403);

    // 4. Mid-stream SSE stillAuthorized + authPolicy.isUserAdmitted after Space revocation
    const authPolicy = createWebAliasAuthPolicy(fixture.prisma as never);
    expect(capturedStillAuthorized).toBeDefined();
    await expect(capturedStillAuthorized!()).resolves.toBe(true);
    await expect(
      authPolicy.isUserAdmitted(
        { id: "user_owner_test", email: "user_owner_test@example.test", emailVerified: true },
        ALIAS_CONFIG,
      ),
    ).resolves.toBe(true);

    fixture.memberships.get("user_owner_test")!.delete("space_alias_test");
    await expect(capturedStillAuthorized!()).resolves.toBe(false);
    await expect(
      authPolicy.isUserAdmitted(
        { id: "user_owner_test", email: "user_owner_test@example.test", emailVerified: true },
        ALIAS_CONFIG,
      ),
    ).resolves.toBe(false);

    fixture.memberships.get("user_owner_test")!.add("space_alias_test");
    fixture.setSessionExpired(true);
    await expect(capturedStillAuthorized!()).resolves.toBe(false);
    fixture.setSessionExpired(false);

    // 5. Invitee without membership: NO Space actor synthesized, can ONLY preview/accept invite
    const inviteePreview = await app.request("/rpc/organizations/invitations/preview", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_invitee_test" },
      body: JSON.stringify({ json: { invitationId: "inv_1" } }),
    });
    expect(inviteePreview.status).toBe(200);
    expect(capturedPendingActor).toBeNull();
  });

  it("checks direct resource Space binding (bot avatars via real readSession, page manifest, page-app) and denies WebSocket upgrades on alias", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const fixture = createMultiSpaceFixture();
    const app = new Hono();
    app.use(
      "*",
      webAliasAccessMiddleware(ALIAS_CONFIG, async () => true),
    );

    // Real requestSessions({ auth, prisma }) path: auth.api.getSession applies the alias marker
    // bidirectionally (rejecting canonical sessions on alias and alias sessions on canonical).
    const auth = {
      api: {
        getSession: vi.fn(async ({ headers }: { headers: Headers }) => {
          const authHeader = headers.get("authorization") ?? "";
          const raw = authHeader.startsWith("Bearer ")
            ? authHeader.slice("Bearer ".length)
            : (headers.get("cookie") ?? "");
          const [uidPart = "", sidPart = ""] = raw.split(";").map((part) => part.trim());
          const userId = uidPart.replace("uid=", "");
          const sessionId = sidPart ? sidPart.replace("sid=", "") : `sess_${userId}`;
          if (!userId) return { headers: new Headers(), response: null };
          const alias = currentWebAliasAccess();
          const marker = fixture.aliasSessionMarkers.get(webAliasSessionMarkerId(sessionId));
          if (alias) {
            if (
              !alias.allowedUserIds.has(userId) ||
              !marker ||
              marker.expiresAt <= new Date() ||
              marker.value !== webAliasSessionMarkerValue(alias, userId)
            ) {
              return { headers: new Headers(), response: null };
            }
          } else if (marker) {
            // Alias session cannot be used on the canonical origin
            return { headers: new Headers(), response: null };
          }
          return {
            headers: new Headers(),
            response: {
              user: { id: userId, email: `${userId}@example.test` },
              session: { id: sessionId },
            },
          };
        }),
      },
    };
    const { readSession, sessionActor } = requestSessions({
      auth: auth as never,
      prisma: fixture.prisma as never,
    });

    mountBotAvatarFiles(
      app,
      fixture.prisma as never,
      async (req) => (await readSession(req, true))?.user.id,
    );
    mountPageWebApp(app, { prisma: fixture.prisma as never, sessionActor });
    mountPageAppRoutes(app, { prisma: fixture.prisma, sessionActor } as never, () => "127.0.0.1");

    const aliasHeaders = {
      "x-forwarded-host": "alias.example.test",
      host: "api:3001",
      cookie: "uid=user_owner_test",
    };

    // Bot avatar for foreign Space on alias -> 404 even without Space header
    const foreignAvatar = await app.request(`${BOT_AVATAR_FILE_PATH}/space_other_test/bot_1/ver1`, {
      headers: aliasHeaders,
    });
    expect(foreignAvatar.status).toBe(404);

    // Pre-existing / canonical session on alias avatar -> 401 via real readSession
    const preExistingAvatar = await app.request(
      `${BOT_AVATAR_FILE_PATH}/space_alias_test/bot_1/ver1`,
      { headers: { ...aliasHeaders, cookie: "uid=user_owner_test; sid=sess_preexisting" } },
    );
    expect(preExistingAvatar.status).toBe(401);

    // Alias session replayed on canonical origin avatar -> 401 via real readSession
    const aliasOnCanonicalAvatar = await app.request(
      `${BOT_AVATAR_FILE_PATH}/space_alias_test/bot_1/ver1`,
      {
        headers: {
          "x-forwarded-host": "canonical.example.test",
          host: "api:3001",
          cookie: "uid=user_owner_test",
        },
      },
    );
    expect(aliasOnCanonicalAvatar.status).toBe(401);

    // Expired alias session marker -> 401 via real readSession
    fixture.aliasSessionMarkers.set(webAliasSessionMarkerId("sess_expired_marker"), {
      value: webAliasSessionMarkerValue(ALIAS_CONFIG, "user_owner_test"),
      expiresAt: new Date(Date.now() - 1_000),
    });
    const expiredMarkerAvatar = await app.request(
      `${BOT_AVATAR_FILE_PATH}/space_alias_test/bot_1/ver1`,
      { headers: { ...aliasHeaders, cookie: "uid=user_owner_test; sid=sess_expired_marker" } },
    );
    expect(expiredMarkerAvatar.status).toBe(401);

    // Page manifest with foreign ?space= -> 401
    const foreignManifest = await app.request(
      "/api/v1/pages/page_alias_1/app.webmanifest?space=space_other_test",
      { headers: aliasHeaders },
    );
    expect(foreignManifest.status).toBe(401);

    // Page manifest after Space membership revocation -> 401
    fixture.memberships.get("user_owner_test")!.delete("space_alias_test");
    const revokedManifest = await app.request("/api/v1/pages/page_alias_1/app.webmanifest", {
      headers: aliasHeaders,
    });
    expect(revokedManifest.status).toBe(401);

    // Page-app token API on alias -> 403
    const pageAppRes = await app.request(PAGE_APP_API_PATH, {
      headers: { "x-forwarded-host": "alias.example.test", host: "api:3001" },
    });
    expect(pageAppRes.status).toBe(403);

    // WebSocket upgrade on alias -> 403 & socket destroyed; canonical -> passes through
    const upstreamUpgrade = vi.fn();
    const guarded = wrapUpgradeWithWebAliasDeny(upstreamUpgrade, ALIAS_CONFIG, async () => true)!;

    const aliasSocket = { write: vi.fn(), destroy: vi.fn() } as unknown as Duplex;
    guarded(
      {
        headers: { host: "api:3001", "x-forwarded-host": "alias.example.test" },
        socket: { remoteAddress: "127.0.0.1" },
      } as unknown as IncomingMessage,
      aliasSocket,
      Buffer.alloc(0),
    );
    await vi.waitFor(() => expect(aliasSocket.destroy).toHaveBeenCalledOnce());
    expect(aliasSocket.write).toHaveBeenCalledWith(expect.stringContaining("403 Forbidden"));
    expect(upstreamUpgrade).not.toHaveBeenCalled();

    const canonicalSocket = { write: vi.fn(), destroy: vi.fn() } as unknown as Duplex;
    guarded(
      {
        headers: { host: "api:3001", "x-forwarded-host": "canonical.example.test" },
        socket: { remoteAddress: "127.0.0.1" },
      } as unknown as IncomingMessage,
      canonicalSocket,
      Buffer.alloc(0),
    );
    await vi.waitFor(() => expect(upstreamUpgrade).toHaveBeenCalledOnce());
  });

  it("enforces fail-closed host/origin/proxy classification, explicit transition routing, and internal probes when canonical", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const canonicalConfig: WebAliasAccessConfig = {
      ...ALIAS_CONFIG,
      origin: "https://apex.example.test",
      host: "apex.example.test",
      isCanonicalOrigin: true,
      transitionOrigins: new Set(["https://legacy.example.test"]),
      transitionHosts: new Set(["legacy.example.test"]),
    };
    const canonicalEnv = {
      ...ENV,
      webOrigin: "https://apex.example.test",
      apiUrl: "https://apex.example.test",
      authUrl: "https://apex.example.test",
      extraAuthOrigins: ["https://legacy.example.test"],
    };
    const fixture = createMultiSpaceFixture(canonicalConfig);

    const app = new Hono();
    app.use(
      "*",
      webAliasAccessMiddleware(canonicalConfig, async () => true),
    );
    app.get("/health", (c) => c.json({ ok: true }));
    app.get("/ready", (c) => c.json({ ok: true }));
    app.get("/internal/health", (c) => c.json({ ok: true }));
    app.get("/api/account/export", (c) => c.json({ ok: true }));
    app.get("/api/account/import", (c) => c.json({ ok: true }));
    app.post("/api/auth/sign-up/email", (c) => c.json({ ok: true }));
    app.post("/api/auth/delete-user", (c) => c.json({ ok: true }));
    app.get("/api/auth/account-security", (c) => c.json({ ok: true }));
    app.post("/api/auth/confirm-identity", (c) => c.json({ ok: true }));
    app.post("/api/auth/change-email", (c) => c.json({ ok: true }));
    app.get("/api/auth/verify-email", (c) => c.json({ ok: true }));
    app.post("/api/auth/request-password-reset", (c) => c.json({ ok: true }));
    app.get("/api/auth/reset-password/:token", (c) => c.json({ ok: true }));
    app.post("/api/auth/reset-password", (c) => c.json({ ok: true }));
    app.get(CHAT_QUEUE_PATH, (c) => c.json({ ok: true }));
    mountAuthCapabilities(app, {
      env: canonicalEnv as never,
      auth: {
        registrationOpen: () => true,
        ssoAvailability: () => "available",
        emailCodeSignIn: true,
        passkeyRpId: "apex.example.test",
      } as never,
      email: {} as never,
      billing: undefined,
      prisma: {} as never,
    });

    const auth = {
      api: {
        getSession: vi.fn(async ({ headers }: { headers: Headers }) => {
          const authHeader = headers.get("authorization") ?? "";
          const raw = authHeader.startsWith("Bearer ")
            ? authHeader.slice("Bearer ".length)
            : (headers.get("cookie") ?? "");
          const [uidPart = "", sidPart = ""] = raw.split(";").map((part) => part.trim());
          const userId = uidPart.replace("uid=", "");
          const sessionId = sidPart ? sidPart.replace("sid=", "") : `sess_${userId}`;
          if (!userId) return { headers: new Headers(), response: null };
          const restricted = currentWebAliasAccess();
          const marker = fixture.aliasSessionMarkers.get(webAliasSessionMarkerId(sessionId));
          if (restricted) {
            if (
              !restricted.allowedUserIds.has(userId) ||
              !marker ||
              marker.expiresAt <= new Date() ||
              marker.value !== webAliasSessionMarkerValue(restricted, userId)
            ) {
              return { headers: new Headers(), response: null };
            }
          } else if (marker) {
            return { headers: new Headers(), response: null };
          }
          return {
            headers: new Headers(),
            response: {
              user: { id: userId, email: `${userId}@example.test`, emailVerified: true },
              session: { id: sessionId },
            },
          };
        }),
      },
    };
    const { requestSession, readPendingAliasUser } = requestSessions({
      auth: auth as never,
      prisma: fixture.prisma as never,
    });

    const base = os.$context<{
      actor: { userId: string; spaceId: string } | null;
      pendingAliasUser?: { userId: string };
    }>();
    const miniRouter = base.router({
      bootstrap: base
        .input(
          z
            .object({ spaceId: z.string().optional(), organizationId: z.string().optional() })
            .optional(),
        )
        .handler(({ context, input }) => {
          const restricted = currentWebAliasAccess();
          if (restricted?.isCanonicalOrigin && context.actor) {
            assertWebAliasRpcInputAllowed(input, restricted, {
              spaceId: context.actor.spaceId,
              organizationId:
                context.actor.spaceId === "space_other_test"
                  ? "org_other_test"
                  : restricted.organizationId,
            });
          } else if (restricted) {
            assertWebAliasRpcInputAllowed(input, restricted);
          }
          if (!context.actor) throw new ORPCError("UNAUTHORIZED");
          return { userId: context.actor.userId, spaceId: context.actor.spaceId };
        }),
      organizations: {
        invitations: {
          preview: base.input(z.object({ invitationId: z.string() })).handler(({ context }) => {
            const userId = context.actor?.userId ?? context.pendingAliasUser?.userId;
            if (!userId) throw new ORPCError("UNAUTHORIZED");
            return { ok: true, userId, hasActor: context.actor !== null };
          }),
        },
      },
    });
    mountRpcRoute(
      app,
      miniRouter as never,
      requestSession as never,
      canonicalEnv,
      readPendingAliasUser,
    );

    const apexHeaders = {
      "x-forwarded-host": "apex.example.test",
      host: "api:3001",
      origin: "https://apex.example.test",
      "content-type": "application/json",
    };
    const transitionHeaders = {
      "x-forwarded-host": "legacy.example.test",
      host: "api:3001",
      origin: "https://legacy.example.test",
      "content-type": "application/json",
    };

    const admit = (userId: string, spaces: string[]) => {
      (canonicalConfig.allowedUserIds as Set<string>).add(userId);
      fixture.memberships.set(userId, new Set(spaces));
      fixture.aliasSessionMarkers.set(webAliasSessionMarkerId(`sess_${userId}`), {
        value: webAliasSessionMarkerValue(canonicalConfig, userId),
        expiresAt: new Date(Date.now() + 3_600_000),
      });
    };
    admit("user_designated_only", ["space_alias_test"]);
    admit("user_other_only", ["space_other_test"]);
    admit("user_other_invitee", []);

    // 1. Canonical apex keeps the designated Space as the default and also opens the other membership.
    //    Transition origin keeps a pre-existing session and refuses an apex session.
    const ownerApex = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...apexHeaders, cookie: "uid=user_owner_test" },
      body: JSON.stringify({ json: {} }),
    });
    expect(ownerApex.status).toBe(200);
    await expect(ownerApex.json()).resolves.toEqual({
      json: { userId: "user_owner_test", spaceId: "space_alias_test" },
    });

    const ownerOtherSpace = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...apexHeaders,
        cookie: "uid=user_owner_test",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({
        json: { spaceId: "space_other_test", organizationId: "org_other_test" },
      }),
    });
    expect(ownerOtherSpace.status).toBe(200);
    await expect(ownerOtherSpace.json()).resolves.toEqual({
      json: { userId: "user_owner_test", spaceId: "space_other_test" },
    });

    const ownerMissingSpace = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...apexHeaders,
        cookie: "uid=user_owner_test",
        "x-rakazo-space-id": "space_missing_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(ownerMissingSpace.status).toBe(401);

    const designatedOnly = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...apexHeaders, cookie: "uid=user_designated_only" },
      body: JSON.stringify({ json: {} }),
    });
    expect(designatedOnly.status).toBe(200);
    await expect(designatedOnly.json()).resolves.toEqual({
      json: { userId: "user_designated_only", spaceId: "space_alias_test" },
    });
    const designatedOnlyOther = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...apexHeaders,
        cookie: "uid=user_designated_only",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(designatedOnlyOther.status).toBe(401);

    const otherOnly = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...apexHeaders, cookie: "uid=user_other_only" },
      body: JSON.stringify({ json: {} }),
    });
    expect(otherOnly.status).toBe(200);
    await expect(otherOnly.json()).resolves.toEqual({
      json: { userId: "user_other_only", spaceId: "space_other_test" },
    });

    const anonymous = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: apexHeaders,
      body: JSON.stringify({ json: {} }),
    });
    expect(anonymous.status).toBe(401);

    fixture.memberships.get("user_owner_test")!.delete("space_other_test");
    const revokedOther = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...apexHeaders,
        cookie: "uid=user_owner_test",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(revokedOther.status).toBe(401);
    fixture.memberships.get("user_owner_test")!.add("space_other_test");

    const preExistingOnApex = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...apexHeaders, cookie: "uid=user_owner_test; sid=sess_preexisting" },
      body: JSON.stringify({ json: {} }),
    });
    expect(preExistingOnApex.status).toBe(401);

    const preExistingOnTransition = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...transitionHeaders,
        cookie: "uid=user_owner_test; sid=sess_preexisting",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(preExistingOnTransition.status).toBe(200);
    await expect(preExistingOnTransition.json()).resolves.toEqual({
      json: { userId: "user_owner_test", spaceId: "space_other_test" },
    });

    const apexSessionOnTransition = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...transitionHeaders,
        cookie: "uid=user_owner_test",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(apexSessionOnTransition.status).toBe(401);

    // 2. Nominated invitee & excluded identity on canonical apex
    const authPolicy = createWebAliasAuthPolicy(fixture.prisma as never);
    await expect(
      authPolicy.isUserAdmitted(
        { id: "user_invitee_test", email: "user_invitee_test@example.test", emailVerified: true },
        canonicalConfig,
      ),
    ).resolves.toBe(true);
    await expect(
      authPolicy.isUserAdmitted(
        { id: "user_third_test", email: "user_third_test@example.test", emailVerified: true },
        canonicalConfig,
      ),
    ).resolves.toBe(false);
    await expect(
      authPolicy.isUserAdmitted(
        { id: "user_other_only", email: "user_other_only@example.test", emailVerified: true },
        canonicalConfig,
      ),
    ).resolves.toBe(true);
    await expect(
      authPolicy.isUserAdmitted(
        {
          id: "user_other_invitee",
          email: "user_other_invitee@example.test",
          emailVerified: true,
        },
        canonicalConfig,
      ),
    ).resolves.toBe(false);

    const inviteePreview = await app.request("/rpc/organizations/invitations/preview", {
      method: "POST",
      headers: { ...apexHeaders, cookie: "uid=user_invitee_test" },
      body: JSON.stringify({ json: { invitationId: "inv_designated_1" } }),
    });
    expect(inviteePreview.status).toBe(200);
    await expect(inviteePreview.json()).resolves.toEqual({
      json: { ok: true, userId: "user_invitee_test", hasActor: false },
    });

    // 2b. Supported native mobile flow (Origin: rakazo:// + Bearer) on canonical apex:
    //     same membership resolution, cross-host token isolation, and anti-spoofing guards
    const mobileApexHeaders = {
      "x-forwarded-host": "apex.example.test",
      host: "api:3001",
      origin: "rakazo://",
      "content-type": "application/json",
    };
    const mobileOwnerApex = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...mobileApexHeaders, authorization: "Bearer uid=user_owner_test" },
      body: JSON.stringify({ json: {} }),
    });
    expect(mobileOwnerApex.status).toBe(200);
    await expect(mobileOwnerApex.json()).resolves.toEqual({
      json: { userId: "user_owner_test", spaceId: "space_alias_test" },
    });

    // A membership the account already holds is reachable from native mobile too.
    const mobileOtherSpace = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...mobileApexHeaders,
        authorization: "Bearer uid=user_owner_test",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(mobileOtherSpace.status).toBe(200);
    await expect(mobileOtherSpace.json()).resolves.toEqual({
      json: { userId: "user_owner_test", spaceId: "space_other_test" },
    });

    // Pre-existing legacy Bearer token (without apex marker) -> 401 on canonical apex
    const mobileLegacyTokenOnApex = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...mobileApexHeaders,
        authorization: "Bearer uid=user_owner_test; sid=sess_preexisting",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(mobileLegacyTokenOnApex.status).toBe(401);

    // Apex Bearer token replayed on transition origin -> 401; legacy Bearer token still works on transition
    const mobileTransitionHeaders = {
      "x-forwarded-host": "legacy.example.test",
      host: "api:3001",
      origin: "rakazo://",
      "content-type": "application/json",
    };
    const mobileApexTokenOnTransition = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...mobileTransitionHeaders,
        authorization: "Bearer uid=user_owner_test",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(mobileApexTokenOnTransition.status).toBe(401);

    const mobileLegacyTokenOnTransition = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...mobileTransitionHeaders,
        authorization: "Bearer uid=user_owner_test; sid=sess_preexisting",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(mobileLegacyTokenOnTransition.status).toBe(200);
    await expect(mobileLegacyTokenOnTransition.json()).resolves.toEqual({
      json: { userId: "user_owner_test", spaceId: "space_other_test" },
    });

    // Cookie+Bearer mix or non-Bearer Authorization on canonical apex -> 403
    const mobileCookieMix = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...mobileApexHeaders,
        authorization: "Bearer uid=user_owner_test",
        cookie: "uid=user_owner_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(mobileCookieMix.status).toBe(403);

    const mobileBasicAuth = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...mobileApexHeaders, authorization: "Basic dXNlcjpwYXNz" },
      body: JSON.stringify({ json: {} }),
    });
    expect(mobileBasicAuth.status).toBe(403);

    // 3. Canonical apex exposes only password recovery + self-identity Account paths (never export/signup/delete)
    const apexCap = await app.request("/api/auth/capabilities", {
      headers: { "x-forwarded-host": "apex.example.test", host: "api:3001" },
    });
    expect(apexCap.status).toBe(200);
    await expect(apexCap.json()).resolves.toMatchObject({
      passwordAuth: true,
      passwordReset: true,
      resetUrl: "https://apex.example.test/reset-password",
      emailCode: false,
      registrationOpen: false,
      passkeyRpId: null,
      providers: [],
    });

    // Transition origin capabilities point password recovery to the validated transition origin
    const transitionCap = await app.request("/api/auth/capabilities", {
      headers: { "x-forwarded-host": "legacy.example.test", host: "api:3001" },
    });
    expect(transitionCap.status).toBe(200);
    await expect(transitionCap.json()).resolves.toMatchObject({
      passwordAuth: true,
      passwordReset: true,
      resetUrl: "https://legacy.example.test/reset-password",
    });

    for (const [label, method, path, headers] of [
      ["account-security on apex", "GET", "/api/auth/account-security", apexHeaders],
      ["confirm-identity on apex", "POST", "/api/auth/confirm-identity", apexHeaders],
      ["change-email on apex", "POST", "/api/auth/change-email", apexHeaders],
      ["request-password-reset on apex", "POST", "/api/auth/request-password-reset", apexHeaders],
      ["reset-password POST on apex", "POST", "/api/auth/reset-password", apexHeaders],
      [
        "verify-email top-level webmail navigation on apex",
        "GET",
        "/api/auth/verify-email?token=tok_1",
        {
          "x-forwarded-host": "apex.example.test",
          host: "api:3001",
          cookie: "uid=user_owner_test",
          "sec-fetch-site": "cross-site",
          "sec-fetch-mode": "navigate",
          "sec-fetch-dest": "document",
        },
      ],
      [
        "reset-password token link top-level navigation on apex",
        "GET",
        "/api/auth/reset-password/tok_1",
        {
          "x-forwarded-host": "apex.example.test",
          host: "api:3001",
          cookie: "uid=user_owner_test",
          "sec-fetch-site": "cross-site",
          "sec-fetch-mode": "navigate",
          "sec-fetch-dest": "document",
        },
      ],
    ] as const) {
      const res = await app.request(path, { method, headers });
      expect(res.status, label).toBe(200);
    }

    // Unknown/ambiguous hosts, invalid proxy metadata, and excluded routes -> 403
    for (const [label, method, path, headers] of [
      ["unknown dotted host", "GET", "/api/account/export", { host: "unknown.example.test" }],
      [
        "unknown X-Forwarded-Host",
        "GET",
        "/api/account/export",
        { host: "api:3001", "x-forwarded-host": "unknown.example.test" },
      ],
      ["missing external host", "GET", "/api/account/export", { host: "api:3001" }],
      [
        "ambiguous X-Forwarded-Host",
        "GET",
        "/api/account/export",
        { host: "api:3001", "x-forwarded-host": "legacy.example.test, apex.example.test" },
      ],
      [
        "conflicting Origin vs X-Forwarded-Host",
        "POST",
        "/rpc/bootstrap",
        { ...transitionHeaders, origin: "https://apex.example.test" },
      ],
      ["protected export on apex", "GET", "/api/account/export", apexHeaders],
      ["protected import on apex", "GET", "/api/account/import", apexHeaders],
      ["protected sign-up on apex", "POST", "/api/auth/sign-up/email", apexHeaders],
      ["protected delete-user on apex", "POST", "/api/auth/delete-user", apexHeaders],
      ["protected chat queue on apex", "GET", CHAT_QUEUE_PATH, apexHeaders],
      [
        "cross-site non-navigation GET on account-security rejected",
        "GET",
        "/api/auth/account-security",
        {
          "x-forwarded-host": "apex.example.test",
          host: "api:3001",
          cookie: "uid=user_owner_test",
          "sec-fetch-site": "cross-site",
          "sec-fetch-mode": "cors",
        },
      ],
      [
        "proxied health probe rejected",
        "GET",
        "/health",
        { host: "api:3001", "x-forwarded-for": "198.51.100.7" },
      ],
    ] as const) {
      const res = await app.request(path, { method, headers });
      expect(res.status, label).toBe(403);
    }

    // 4. Documented direct internal probes succeed
    for (const path of ["/health", "/ready", "/internal/health"] as const) {
      const res = await app.request(path, { headers: { host: "127.0.0.1:3001" } });
      expect(res.status, `direct ${path}`).toBe(200);
    }

    // 5. WebSocket upgrade guard: denies canonical/unknown/untrusted, passes trusted transition origin
    const upstreamUpgrade = vi.fn();
    const guarded = wrapUpgradeWithWebAliasDeny(
      upstreamUpgrade,
      canonicalConfig,
      async (peer) => peer === "127.0.0.1",
    )!;

    for (const [label, headers, remoteAddress] of [
      ["unknown host", { host: "unknown.example.test" }, "127.0.0.1"],
      [
        "untrusted transition XFH",
        { host: "api:3001", "x-forwarded-host": "legacy.example.test" },
        "198.51.100.7",
      ],
      [
        "canonical apex",
        { host: "api:3001", "x-forwarded-host": "apex.example.test" },
        "127.0.0.1",
      ],
    ] as const) {
      const sock = { write: vi.fn(), destroy: vi.fn() } as unknown as Duplex;
      guarded(
        { headers, socket: { remoteAddress } } as unknown as IncomingMessage,
        sock,
        Buffer.alloc(0),
      );
      await vi.waitFor(() => expect(sock.destroy, label).toHaveBeenCalledOnce());
    }
    expect(upstreamUpgrade).not.toHaveBeenCalled();

    const transitionSock = { write: vi.fn(), destroy: vi.fn() } as unknown as Duplex;
    guarded(
      {
        headers: { host: "api:3001", "x-forwarded-host": "legacy.example.test" },
        socket: { remoteAddress: "127.0.0.1" },
      } as unknown as IncomingMessage,
      transitionSock,
      Buffer.alloc(0),
    );
    await vi.waitFor(() => expect(upstreamUpgrade).toHaveBeenCalledOnce());
  });
});

describe("resolveWebAliasSession with mixed pilotCanEnterSpace outcomes", () => {
  const userId = "user_mixed";
  const sessionId = "sess_mixed";
  const canonical: WebAliasAccessConfig = {
    ...ALIAS_CONFIG,
    origin: "https://apex.example.test",
    host: "apex.example.test",
    isCanonicalOrigin: true,
    allowedUserIds: new Set([userId, "user_owner_test"]),
  };
  const secondary: WebAliasAccessConfig = {
    ...ALIAS_CONFIG,
    allowedUserIds: new Set([userId]),
  };

  function sessionPrisma(
    spaces: Array<{ spaceId: string; organizationId: string }>,
    allowed: string[],
    order: "given" | "reversed",
    config: WebAliasAccessConfig,
  ) {
    const rows = order === "reversed" ? [...spaces].reverse() : [...spaces];
    const allowedSet = new Set(allowed);
    return {
      verification: {
        findFirst: vi.fn(async ({ where }: { where: { identifier: string; value: string } }) => {
          if (
            where.identifier === webAliasSessionMarkerId(sessionId) &&
            where.value === webAliasSessionMarkerValue(config, userId)
          ) {
            return { id: "ver_mixed" };
          }
          return null;
        }),
      },
      spaceMember: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          const spaceId = where.spaceId as string | undefined;
          const organizationId = where.organizationId as string | undefined;
          const match = rows.find(
            (row) =>
              (!spaceId || row.spaceId === spaceId) &&
              (!organizationId || row.organizationId === organizationId),
          );
          if (!match) return null;
          return {
            id: `sm_${match.spaceId}`,
            spaceId: match.spaceId,
            organizationId: match.organizationId,
            space: { pausedAt: null },
          };
        }),
        findMany: vi.fn(async () =>
          rows.map((row) => ({
            id: `sm_${row.spaceId}`,
            spaceId: row.spaceId,
            organizationId: row.organizationId,
          })),
        ),
      },
      $queryRaw: vi.fn(async (_query: TemplateStringsArray, ...values: unknown[]) => {
        const spaceId = values.find((value) => typeof value === "string");
        return [{ visible: typeof spaceId === "string" && allowedSet.has(spaceId) }];
      }),
    };
  }

  async function resolve(
    spaces: Array<{ spaceId: string; organizationId: string }>,
    allowed: string[],
    order: "given" | "reversed",
    config: WebAliasAccessConfig,
    requested?: string,
  ) {
    vi.stubEnv("KOALA_PILOT", "1");
    const resolved = await resolveWebAliasSession(
      sessionPrisma(spaces, allowed, order, config) as never,
      new Request(config.origin),
      {
        user: { id: userId, email: "mixed@example.test" },
        session: { id: sessionId },
      },
      requested,
      config,
    );
    return resolved?.actor.spaceId ?? null;
  }

  const sameOrg = [
    { spaceId: ALIAS_CONFIG.spaceId, organizationId: ALIAS_CONFIG.organizationId },
    { spaceId: "space_sibling_test", organizationId: ALIAS_CONFIG.organizationId },
  ];
  const twoOrgs = [
    { spaceId: ALIAS_CONFIG.spaceId, organizationId: ALIAS_CONFIG.organizationId },
    { spaceId: "space_other_test", organizationId: "org_other_test" },
  ];
  const twoAllowed = [
    { spaceId: "space_z_allowed", organizationId: "org_other_test" },
    { spaceId: "space_a_allowed", organizationId: "org_alias_test" },
  ];

  it("binds an enterable Space on the canonical apex when the designated Space is denied, independent of row order", async () => {
    for (const order of ["given", "reversed"] as const) {
      await expect(
        resolve(sameOrg, ["space_sibling_test"], order, canonical),
        `same org ${order}`,
      ).resolves.toBe("space_sibling_test");
      await expect(
        resolve(twoOrgs, ["space_other_test"], order, canonical),
        `two orgs ${order}`,
      ).resolves.toBe("space_other_test");
      await expect(
        resolve(twoAllowed, ["space_a_allowed", "space_z_allowed"], order, canonical),
        `smallest ${order}`,
      ).resolves.toBe("space_a_allowed");
    }
  });

  it("refuses the canonical apex when every Space is denied, including a requested Space the account may not enter", async () => {
    for (const order of ["given", "reversed"] as const) {
      await expect(resolve(twoOrgs, [], order, canonical), order).resolves.toBeNull();
      await expect(
        resolve(twoOrgs, ["space_other_test"], order, canonical, ALIAS_CONFIG.spaceId),
        `requested denied ${order}`,
      ).resolves.toBeNull();
    }
  });

  it("keeps the requested enterable Space and the designated Space when that Space is enterable", async () => {
    for (const order of ["given", "reversed"] as const) {
      await expect(
        resolve(twoOrgs, ["space_other_test"], order, canonical, "space_other_test"),
        `requested ${order}`,
      ).resolves.toBe("space_other_test");
      await expect(
        resolve(twoOrgs, [ALIAS_CONFIG.spaceId], order, canonical),
        `designated ${order}`,
      ).resolves.toBe(ALIAS_CONFIG.spaceId);
    }
  });

  it("keeps a secondary alias pinned to the designated Space", async () => {
    for (const order of ["given", "reversed"] as const) {
      await expect(
        resolve(twoOrgs, ["space_other_test"], order, secondary),
        `other only ${order}`,
      ).resolves.toBeNull();
      await expect(
        resolve(twoOrgs, [ALIAS_CONFIG.spaceId], order, secondary),
        `designated ${order}`,
      ).resolves.toBe(ALIAS_CONFIG.spaceId);
      await expect(resolve(twoOrgs, [], order, secondary), `none ${order}`).resolves.toBeNull();
      await expect(
        resolve(
          twoOrgs,
          ["space_other_test", ALIAS_CONFIG.spaceId],
          order,
          secondary,
          "space_other_test",
        ),
        `foreign header ${order}`,
      ).resolves.toBeNull();
    }
  });
});

describe("canonical apex route visibility for both memberships and a Secondfire-only account", () => {
  const BOTH = "user_both";
  const ONLY = "user_secondfire";
  const ORG_SF = "org_alias_test";
  const SPACE_SF = "space_alias_test";
  const ORG_OTHER = "org_other_test";
  const SPACE_OTHER = "space_other_test";
  const AVATAR = "data:image/png;base64,iVBORw0KGgo=";
  const canonical: WebAliasAccessConfig = {
    ...ALIAS_CONFIG,
    origin: "https://apex.example.test",
    host: "apex.example.test",
    isCanonicalOrigin: true,
    allowedUserIds: new Set([BOTH, ONLY]),
    transitionOrigins: new Set(["https://legacy.example.test"]),
    transitionHosts: new Set(["legacy.example.test"]),
  };
  const memberships = [
    {
      userId: BOTH,
      spaceId: SPACE_SF,
      organizationId: ORG_SF,
      role: "owner",
      member: { role: "owner" },
      space: { name: "Secondfire", isDefault: true, deletingAt: null, pausedAt: null },
    },
    {
      userId: BOTH,
      spaceId: SPACE_OTHER,
      organizationId: ORG_OTHER,
      role: "owner",
      member: { role: "owner" },
      space: { name: "North", isDefault: true, deletingAt: null, pausedAt: null },
    },
    {
      userId: ONLY,
      spaceId: SPACE_SF,
      organizationId: ORG_SF,
      role: "member",
      member: { role: "member" },
      space: { name: "Secondfire", isDefault: true, deletingAt: null, pausedAt: null },
    },
  ];

  function belongs(userId: string, spaceId: string) {
    return memberships.some((row) => row.userId === userId && row.spaceId === spaceId);
  }

  function matches(row: (typeof memberships)[number], where: Record<string, unknown> | undefined) {
    if (!where) return true;
    if (typeof where.userId === "string" && where.userId !== row.userId) return false;
    if (typeof where.spaceId === "string" && where.spaceId !== row.spaceId) return false;
    const spaceIn = (where.spaceId as { in?: string[] } | undefined)?.in;
    if (spaceIn && !spaceIn.includes(row.spaceId)) return false;
    if (typeof where.organizationId === "string" && where.organizationId !== row.organizationId)
      return false;
    const branches = where.OR as Array<Record<string, unknown>> | undefined;
    if (branches) {
      const hit = branches.some((branch) => {
        if (typeof branch.organizationId === "string")
          return branch.organizationId === row.organizationId;
        const orgIn = (branch.organizationId as { in?: string[] } | undefined)?.in;
        if (orgIn) return orgIn.includes(row.organizationId);
        const guest = (branch.member as { role?: string } | undefined)?.role;
        return guest === "guest" && row.member.role === "guest";
      });
      if (!hit) return false;
    }
    return true;
  }

  function routePrisma(usageSpaceIds: string[][]) {
    const userOf = (where: { user?: { email?: unknown }; userId?: string }) =>
      where.user?.email ? undefined : where.userId;
    const prisma = {
      spaceMember: {
        findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) =>
          memberships.filter((row) => matches(row, where)),
        ),
        findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
          const row = memberships.find((candidate) => matches(candidate, where));
          return row
            ? { spaceId: row.spaceId, organizationId: row.organizationId, role: row.role }
            : null;
        }),
        findUnique: vi.fn(
          async ({ where }: { where: { spaceId_userId: { spaceId: string; userId: string } } }) => {
            const key = where.spaceId_userId;
            return (
              memberships.find((row) => row.spaceId === key.spaceId && row.userId === key.userId) ??
              null
            );
          },
        ),
        groupBy: vi.fn(async () => []),
      },
      organization: {
        findMany: vi.fn(async ({ where }: { where: { members: { some: { userId: string } } } }) => {
          const seen = new Map<string, string>();
          for (const row of memberships.filter(
            (candidate) => candidate.userId === where.members.some.userId,
          )) {
            seen.set(row.organizationId, row.organizationId === ORG_SF ? "Secondfire" : "North");
          }
          return [...seen].map(([id, name]) => ({
            id,
            name,
            allowGuests: false,
            allowPersonalMcp: false,
            allowCustomApis: false,
            allowPersonalPlugins: false,
            allowPersonalModels: false,
            allowNeverAsk: false,
            allowPermanentApprovals: false,
            spaces: [{ id: id === ORG_SF ? SPACE_SF : SPACE_OTHER }],
            members: [{ role: "member" }],
          }));
        }),
        findFirst: vi.fn(async () => null),
        findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => ({
          name: where.id === ORG_SF ? "Secondfire" : "North",
          allowedDomains: [],
        })),
      },
      member: {
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: { userId?: string; organizationId?: string; user?: { email?: string } };
          }) => {
            if (where.user?.email) return null;
            const row = memberships.find(
              (candidate) =>
                candidate.userId === userOf(where) &&
                candidate.organizationId === where.organizationId,
            );
            return row ? { role: row.member.role } : null;
          },
        ),
        findMany: vi.fn(async () => []),
        groupBy: vi.fn(async ({ where }: { where: { organizationId: { in: string[] } } }) =>
          where.organizationId.in.map((organizationId) => ({
            organizationId,
            _count: { _all: 1 },
          })),
        ),
      },
      user: {
        findUnique: vi.fn(async () => ({ timezone: "UTC", name: "Ada", emailVerified: true })),
        findUniqueOrThrow: vi.fn(async () => ({
          timezone: "UTC",
          name: "Ada",
          emailVerified: true,
        })),
      },
      invitation: {
        findFirst: vi.fn(async () => null),
        count: vi.fn(async () => 0),
        updateMany: vi.fn(async () => ({ count: 0 })),
        create: vi.fn(async ({ data }: { data: { id: string } }) => data),
      },
      securityEvent: {
        count: vi.fn(async () => 0),
        create: vi.fn(async () => ({ id: "security_event" })),
      },
      bot: {
        findMany: vi.fn(async () => []),
        findFirst: vi.fn(async ({ where }: { where: { id?: string; spaceId?: string } }) =>
          where.id === "bot_photo" && where.spaceId && belongs(routeUser, where.spaceId)
            ? { color: AVATAR }
            : null,
        ),
        groupBy: vi.fn(async () => []),
      },
      space: {
        findUnique: vi.fn(async () => null),
        findMany: vi.fn(async () => []),
      },
      $queryRaw: vi.fn(async (query: unknown, ...rest: unknown[]) => {
        const sql = Array.isArray(query)
          ? (query as string[]).join(" ")
          : ((query as { strings?: string[] }).strings ?? []).join(" ");
        const values = Array.isArray(query)
          ? rest
          : ((query as { values?: unknown[] }).values ?? []);
        if (sql.includes("secondfire_pilot_space_visible")) {
          const spaceId = String(values[0]);
          return [{ visible: belongs(routeUser, spaceId) }];
        }
        for (const value of values) {
          if (Array.isArray(value) && value.some((id) => id === SPACE_SF || id === SPACE_OTHER)) {
            usageSpaceIds.push(value.filter((id): id is string => typeof id === "string"));
          }
        }
        if (sql.includes("usage_records") || sql.includes("WITH RECURSIVE")) {
          return [
            {
              totals: { modelCalls: 0 },
              days: [],
              models: [],
              routines: [],
              bots: [],
              modelOptions: [],
            },
          ];
        }
        return [];
      }),
      $executeRaw: vi.fn(async () => 0),
      $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const client = new Proxy(prisma, {
      get(target, prop) {
        if (prop in target) return target[prop as keyof typeof target];
        if (prop === "then") return undefined;
        return {
          findMany: async () => [],
          findFirst: async () => null,
          findUnique: async () => null,
          groupBy: async () => [],
          count: async () => 0,
          create: async () => ({ id: "row" }),
          updateMany: async () => ({ count: 0 }),
          deleteMany: async () => ({ count: 0 }),
        };
      },
    });
    return client;
  }

  let routeUser = BOTH;
  const usageSpaceIds: string[][] = [];
  const prisma = routePrisma(usageSpaceIds);
  const handler = new RPCHandler(
    createRouter({
      prisma: prisma as unknown as PrismaClient,
      env: {
        defaultProvider: "fake",
        defaultModel: "fake-model",
        webOrigin: "https://apex.example.test",
        screenProxySecret: "fake-test-secret",
        sandboxProvider: "fake",
        agentRuntime: "fake",
        invitationRecipientKey: "invitation-recipient-test-key",
      },
      dataDir: "/tmp/rakazo-alias-route-test",
    } as unknown as RouterDeps),
    {
      clientInterceptors: [
        onError((error, { path, signal }) => handleRpcError(error, path, signal)),
      ],
    },
  );

  function actor(userId: string, spaceId: string): Actor {
    return { userId, spaceId, email: "ada@example.test", isDeploymentOwner: false };
  }

  async function rpc(path: string, current: Actor, json: unknown = {}, config = canonical) {
    routeUser = current.userId;
    const handled = await runWithWebAliasAccess(config, () =>
      handler.handle(
        new Request(`http://127.0.0.1/rpc/${path}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ json }),
        }),
        { prefix: "/rpc", context: { actor: current } },
      ),
    );
    if (!handled.response) throw new Error(`${path} did not match`);
    const text = await handled.response.text();
    return { status: handled.response.status, text };
  }

  function organizationIds(text: string) {
    return [...text.matchAll(/"id":"(org_[^"]+)"/g)].map((match) => match[1]);
  }

  function spaceIds(text: string) {
    return [...text.matchAll(/"id":"(space_[^"]+)"/g)].map((match) => match[1]);
  }

  it("lists both organizations for a member of both and only Secondfire for the other account", async () => {
    const both = await rpc("organizations/list", actor(BOTH, SPACE_SF));
    expect(both.status).toBe(200);
    expect(organizationIds(both.text).sort()).toEqual([ORG_OTHER, ORG_SF].sort());
    expect(both.text).toContain(SPACE_OTHER);

    const only = await rpc("organizations/list", actor(ONLY, SPACE_SF));
    expect(only.status).toBe(200);
    expect(organizationIds(only.text)).toEqual([ORG_SF]);
    expect(only.text).not.toContain(ORG_OTHER);
    expect(only.text).not.toContain(SPACE_OTHER);
  });

  it("offers the first bot only to an account that may create it", async () => {
    const limited = await rpc("spaces/list", actor(BOTH, SPACE_OTHER), {});
    expect(limited.text).toContain('"firstBotDue":false');
    const full = { ...canonical, fullAccessUserIds: new Set([BOTH]) };
    const listed = await rpc("spaces/list", actor(BOTH, SPACE_OTHER), {}, full);
    expect(listed.text).toContain('"firstBotDue":true');
  });

  it("lists the active organization's Spaces and never the other organization for a Secondfire-only account", async () => {
    const both = await rpc("spaces/list", actor(BOTH, SPACE_OTHER), {});
    expect(both.status).toBe(200);
    expect(spaceIds(both.text)).toContain(SPACE_OTHER);
    expect(spaceIds(both.text)).not.toContain(SPACE_SF);

    const only = await rpc("spaces/list", actor(ONLY, SPACE_SF), {});
    expect(only.status).toBe(200);
    expect(spaceIds(only.text)).toContain(SPACE_SF);
    expect(only.text).not.toContain(SPACE_OTHER);
    expect(only.text).not.toContain(ORG_OTHER);
  });

  it("counts usage in every Space a dual member may enter and never in the other Space for a Secondfire-only account", async () => {
    usageSpaceIds.length = 0;
    const both = await rpc("usage/breakdown", actor(BOTH, SPACE_SF), {});
    expect(both.status).toBe(200);
    expect(usageSpaceIds.flat()).toEqual(expect.arrayContaining([SPACE_SF, SPACE_OTHER]));

    usageSpaceIds.length = 0;
    const only = await rpc("usage/breakdown", actor(ONLY, SPACE_SF), {});
    expect(only.status).toBe(200);
    expect(usageSpaceIds.flat()).toContain(SPACE_SF);
    expect(usageSpaceIds.flat()).not.toContain(SPACE_OTHER);
  });

  it("serves an avatar in the other Space only to an account that may enter it", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const version = createHash("sha256").update(AVATAR).digest("hex").slice(0, 32);
    const app = new Hono();
    mountBotAvatarFiles(app, prisma as unknown as PrismaClient, async () => routeUser);
    const get = (userId: string, spaceId: string) => {
      routeUser = userId;
      return runWithWebAliasAccess(canonical, () =>
        app.request(`${BOT_AVATAR_FILE_PATH}/${spaceId}/bot_photo/${version}`),
      );
    };
    expect((await get(BOTH, SPACE_OTHER)).status).toBe(200);
    expect((await get(ONLY, SPACE_OTHER)).status).toBe(404);
    expect((await get(ONLY, SPACE_SF)).status).toBe(200);
  });

  it("lets a dual member invite the other organization and refuses that invite for a Secondfire-only account", async () => {
    vi.stubEnv("KOALA_WEB_ALIAS_ORIGIN", "https://apex.example.test");
    vi.stubEnv("KOALA_WEB_ALIAS_ORGANIZATION_ID", ORG_SF);
    vi.stubEnv("KOALA_WEB_ALIAS_SPACE_ID", SPACE_SF);
    vi.stubEnv("KOALA_WEB_ALIAS_ALLOWED_USER_IDS", `${BOTH},${ONLY}`);
    vi.stubEnv("KOALA_WEB_ALIAS_TRANSITION_ORIGINS", "https://legacy.example.test");
    const both = await rpc("organizations/invitations/create", actor(BOTH, SPACE_OTHER), {
      organizationId: ORG_OTHER,
      email: "guest@example.test",
    });
    expect(both.status).toBe(200);
    expect(both.text).toContain("https://legacy.example.test/join/");
    expect(both.text).not.toContain("https://apex.example.test/join/");

    const only = await rpc("organizations/invitations/create", actor(ONLY, SPACE_SF), {
      organizationId: ORG_OTHER,
      email: "guest@example.test",
    });
    expect(only.status).not.toBe(200);
    expect(only.text).toContain("This organization is not available on this address.");
    expect(only.text).not.toContain("/join/");
  });
});

describe("canonical full access", () => {
  const owner = "user_owner_test";
  const secondfire = "user_secondfire";
  const apex: WebAliasAccessConfig = {
    origin: "https://apex.example.test",
    host: "apex.example.test",
    organizationId: "org_alias_test",
    spaceId: "space_alias_test",
    allowedUserIds: new Set([owner, secondfire]),
    isCanonicalOrigin: true,
    fullAccessUserIds: new Set([owner]),
  };
  const apexEnv = {
    ...ENV,
    webOrigin: apex.origin,
    apiUrl: apex.origin,
    authUrl: apex.origin,
  };

  function screenDeps() {
    const connectScreen = vi.fn(async () => ({ url: "https://screen.example/vnc.html" }));
    const prisma = {
      bot: {
        findFirst: vi.fn(async () => ({
          id: "bot-1",
          screenGeneration: 2,
          thread: { id: "thread-1" },
          computer: {
            id: "computer-1",
            screenGeneration: 3,
            kind: "e2b",
            scope: "team",
            state: "running",
            providerRef: "sandbox-ref-1",
            homeKey: "home-1",
            controlHolder: "none",
            controlLeaseId: null,
            controlLeaseExpiresAt: null,
            controlBotId: null,
          },
        })),
      },
      computer: {
        updateMany: vi.fn(async () => ({ count: 1 })),
        findUnique: vi.fn(async () => null),
      },
      $executeRaw: vi.fn(async () => 1),
      computerExecutionLease: { findUnique: vi.fn(async () => null) },
      spaceMember: {
        findFirst: vi.fn(async () => ({
          spaceId: "space_alias_test",
          organizationId: "org_alias_test",
        })),
      },
    };
    const deps = {
      prisma,
      sandbox: { connectScreen },
      events: { releaseUserControl: vi.fn(async () => true), append: vi.fn(async () => undefined) },
      jobs: { enqueue: vi.fn(async () => undefined), cancel: vi.fn(async () => undefined) },
      env: {
        defaultProvider: "fake",
        defaultModel: "fake-model",
        webOrigin: apex.origin,
        screenProxySecret: "fake-test-secret",
        sandboxProvider: "e2b",
      },
      dataDir: "/tmp/rakazo-router-test",
    } as unknown as RouterDeps;
    return { deps, connectScreen };
  }

  function appFor(config: WebAliasAccessConfig, deps: RouterDeps) {
    const app = new Hono();
    const readUserId = async (request: Request) => {
      const match = /(?:^|; )uid=([^;]+)/.exec(request.headers.get("cookie") ?? "");
      return match?.[1] ?? null;
    };
    app.use(
      "*",
      webAliasAccessMiddleware(config, async () => true, readUserId),
    );
    app.get("/api/account/export", (c) => c.json({ ok: true }));
    app.post("/api/account/import", (c) => c.json({ ok: true }));
    app.post("/api/secondfire/sources", (c) => c.json({ ok: true }));
    app.get("/api/secondfire/chats/:chat/invites", (c) => c.json({ ok: true }));
    app.post("/api/voice/speak", (c) => c.json({ ok: true }));
    app.post("/api/voice/transcribe", (c) => c.json({ ok: true }));
    app.all("/api/devices", (c) => c.json({ ok: true }));
    app.all("/api/devices/*", (c) => c.json({ ok: true }));
    app.get("/api/bots/export", (c) => c.json({ ok: true }));
    app.post("/api/bots/export", (c) => c.json({ ok: true }));
    app.get("/api/audit-events/export", (c) => c.json({ ok: true }));
    app.get("/api/v1/pages/shared/:token", (c) => c.json({ ok: true }));
    app.post("/api/auth/phone-pairing/create", (c) => c.json({ ok: true }));
    app.post("/api/auth/phone-pairing/exchange", (c) => c.json({ ok: true }));
    app.get("/api/auth/phone-pairing/list", (c) => c.json({ ok: true }));
    app.post("/api/auth/phone-pairing/revoke", (c) => c.json({ ok: true }));
    app.get("/api/auth/account-switching/accounts", (c) => c.json({ ok: true }));
    app.post("/api/auth/account-switching/switch", (c) => c.json({ ok: true }));
    app.post("/api/auth/account-switching/remember", (c) => c.json({ ok: true }));
    app.post("/api/auth/sign-up/email", (c) => c.json({ ok: true }));
    app.post("/api/auth/delete-user", (c) => c.json({ ok: true }));
    app.post("/api/auth/first-account", (c) => c.json({ ok: true }));
    const requestSession = async (request: Request) => {
      const userId = await readUserId(request);
      if (!userId) return null;
      return {
        actor: {
          userId,
          spaceId: config.spaceId,
          email: "ada@example.test",
          isDeploymentOwner: false,
        },
        sessionId: `sess_${userId}`,
        spacePaused: false,
      };
    };
    mountRpcRoute(app, buildRouter(deps) as never, requestSession as never, apexEnv);
    return app;
  }

  function headers(config: WebAliasAccessConfig, userId: string) {
    return {
      "x-forwarded-host": config.host,
      host: "api:3001",
      origin: config.origin,
      cookie: `uid=${userId}`,
      "content-type": "application/json",
    };
  }

  it("admits a native JSON pairing only with a listed canonical session", async () => {
    const app = appFor(apex, screenDeps().deps);
    const native = new Headers(headers(apex, owner));
    native.delete("origin");
    const pair = (extra: Record<string, string>) =>
      app.request("/api/devices/pair", {
        method: "POST",
        headers: { ...Object.fromEntries(native), ...extra },
      });
    expect((await pair({})).status).toBe(200);
    expect((await pair({ cookie: `uid=${secondfire}` })).status).toBe(403);
    expect((await pair({ cookie: "" })).status).toBe(401);
    expect((await pair({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await pair({ "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await pair({ origin: "null" })).status).toBe(403);
    expect((await pair({ origin: "https://other.example.test" })).status).toBe(403);
    expect((await pair({ referer: apex.origin })).status).toBe(403);
    const secondary = appFor(
      { ...ALIAS_CONFIG, fullAccessUserIds: new Set([owner]) },
      screenDeps().deps,
    );
    const secondaryHeaders = new Headers(headers(ALIAS_CONFIG, owner));
    secondaryHeaders.delete("origin");
    expect(
      (await secondary.request("/api/devices/pair", { method: "POST", headers: secondaryHeaders }))
        .status,
    ).toBe(403);
    expect((await pair({ "content-type": "text/plain" })).status).toBe(403);
    expect(
      (await app.request("/api/account/import", { method: "POST", headers: native })).status,
    ).toBe(403);
  });

  it("opens the hidden HTTP surfaces for a listed account on the canonical apex only", async () => {
    const { deps } = screenDeps();
    const opened = appFor(apex, deps);
    const ownerHeaders = headers(apex, owner);
    for (const [method, path] of [
      ["GET", "/api/account/export"],
      ["POST", "/api/account/import"],
      ["POST", "/api/secondfire/sources"],
      ["GET", "/api/secondfire/chats/room-1/invites"],
    ] as const) {
      const response = await opened.request(path, { method, headers: ownerHeaders });
      expect(response.status, `${method} ${path}`).toBe(200);
    }

    const guestHeaders = headers(apex, secondfire);
    const refused = await opened.request("/api/account/export", {
      method: "GET",
      headers: guestHeaders,
    });
    expect(refused.status).toBe(403);

    const emptyConfig = { ...apex };
    delete emptyConfig.fullAccessUserIds;
    const empty = appFor(emptyConfig, deps);
    const today = await empty.request("/api/account/export", {
      method: "GET",
      headers: ownerHeaders,
    });
    expect(today.status).toBe(403);

    const secondary: WebAliasAccessConfig = {
      ...ALIAS_CONFIG,
      allowedUserIds: new Set([owner, secondfire]),
      fullAccessUserIds: new Set([owner]),
    };
    const pinned = appFor(secondary, deps);
    const pinnedExport = await pinned.request("/api/account/export", {
      method: "GET",
      headers: headers(secondary, owner),
    });
    expect(pinnedExport.status).toBe(403);
  });

  it("opens the remaining owner surfaces for a listed account and keeps sign-up closed", async () => {
    const { deps } = screenDeps();
    const opened = appFor(apex, deps);
    const ownerHeaders = headers(apex, owner);
    const openedPaths = [
      ["POST", "/api/voice/speak"],
      ["POST", "/api/voice/transcribe"],
      ["POST", "/api/devices/pair"],
      ["GET", "/api/devices"],
      ["GET", "/api/bots/export"],
      ["POST", "/api/bots/export"],
      ["GET", "/api/audit-events/export"],
      ["GET", "/api/v1/pages/shared/tok_1"],
      ["POST", "/api/auth/phone-pairing/create"],
      ["POST", "/api/auth/phone-pairing/exchange"],
      ["GET", "/api/auth/phone-pairing/list"],
      ["POST", "/api/auth/phone-pairing/revoke"],
      ["GET", "/api/auth/account-switching/accounts"],
      ["POST", "/api/auth/account-switching/switch"],
      ["POST", "/api/auth/account-switching/remember"],
    ] as const;
    for (const [method, path] of openedPaths) {
      const response = await opened.request(path, { method, headers: ownerHeaders });
      expect(response.status, `${method} ${path}`).toBe(200);
    }
    for (const [method, path] of [
      ["POST", "/api/auth/sign-up/email"],
      ["POST", "/api/auth/delete-user"],
      ["POST", "/api/auth/first-account"],
    ] as const) {
      const response = await opened.request(path, { method, headers: ownerHeaders });
      expect(response.status, `${method} ${path}`).toBe(403);
    }
    const bearer = await opened.request("/api/voice/speak", {
      method: "POST",
      headers: { ...ownerHeaders, authorization: "Bearer owner-token" },
    });
    expect(bearer.status).toBe(403);

    const guestHeaders = headers(apex, secondfire);
    for (const [method, path] of openedPaths) {
      if (path === "/api/auth/phone-pairing/exchange") continue;
      const response = await opened.request(path, { method, headers: guestHeaders });
      expect(response.status, `guest ${method} ${path}`).toBe(403);
    }

    let lookups = 0;
    const counting = new Hono();
    counting.use(
      "*",
      webAliasAccessMiddleware(
        apex,
        async () => true,
        async () => {
          lookups += 1;
          return owner;
        },
      ),
    );
    counting.post("/api/voice/speak", (c) => c.json({ ok: true }));
    counting.post("/api/auth/phone-pairing/exchange", (c) => c.json({ ok: true }));
    const anonymousVoice = await counting.request("/api/voice/speak", {
      method: "POST",
      headers: { "x-forwarded-host": apex.host, host: "api:3001", origin: apex.origin },
    });
    expect(anonymousVoice.status).toBe(403);
    expect(lookups).toBe(0);
    const anonymousExchange = await counting.request("/api/auth/phone-pairing/exchange", {
      method: "POST",
      headers: { "x-forwarded-host": apex.host, host: "api:3001", origin: apex.origin },
    });
    expect(anonymousExchange.status).toBe(200);
    expect(lookups).toBe(0);

    const secondary: WebAliasAccessConfig = {
      ...ALIAS_CONFIG,
      allowedUserIds: new Set([owner, secondfire]),
      fullAccessUserIds: new Set([owner]),
    };
    const pinned = appFor(secondary, deps);
    for (const [method, path] of openedPaths) {
      const response = await pinned.request(path, {
        method,
        headers: headers(secondary, owner),
      });
      expect(response.status, `secondary ${method} ${path}`).toBe(403);
    }
  });

  it("mints a computer screen ticket only for a canonical full-access account", async () => {
    const { deps, connectScreen } = screenDeps();
    const opened = appFor(apex, deps);
    const call = (app: Hono, config: WebAliasAccessConfig, userId: string) =>
      app.request("/rpc/computer/screenUrl", {
        method: "POST",
        headers: headers(config, userId),
        body: JSON.stringify({ json: { botId: "bot-1", preview: true } }),
      });
    const ticket = await call(opened, apex, owner);
    expect(ticket.status).toBe(200);
    const body = (await ticket.json()) as { json: { url: string } };
    const parsed = openScreenCapability(new URL(body.json.url).pathname, "fake-test-secret");
    expect(parsed?.target).toBeTruthy();
    expect(connectScreen).toHaveBeenCalledOnce();

    const status = await opened.request("/rpc/computer/status", {
      method: "POST",
      headers: headers(apex, secondfire),
      body: JSON.stringify({ json: { botId: "bot-1" } }),
    });
    expect(status.status).toBe(403);

    connectScreen.mockClear();
    const guest = await call(opened, apex, secondfire);
    expect(guest.status).toBe(403);
    expect(await guest.json()).toMatchObject({
      json: { code: "FORBIDDEN", message: "This action is not available on this address." },
    });
    expect(connectScreen).not.toHaveBeenCalled();

    const emptyConfig = { ...apex };
    delete emptyConfig.fullAccessUserIds;
    const emptyTicket = await call(appFor(emptyConfig, deps), emptyConfig, owner);
    expect(emptyTicket.status).toBe(403);
    expect(connectScreen).not.toHaveBeenCalled();

    const secondary: WebAliasAccessConfig = {
      ...ALIAS_CONFIG,
      allowedUserIds: new Set([owner, secondfire]),
      fullAccessUserIds: new Set([owner]),
    };
    const pinnedTicket = await call(appFor(secondary, deps), secondary, owner);
    expect(pinnedTicket.status).toBe(403);
    expect(connectScreen).not.toHaveBeenCalled();
  });

  it("opens /api/v1 through the real session wiring once, and only for a listed canonical account", async () => {
    const fixture = createMultiSpaceFixture(apex);
    fixture.memberships.set(secondfire, new Set([apex.spaceId]));
    fixture.aliasSessionMarkers.set(webAliasSessionMarkerId(`sess_${secondfire}`), {
      value: webAliasSessionMarkerValue(apex, secondfire),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const getSession = vi.fn(async ({ headers }: { headers: Headers }) => {
      const raw = headers.get("cookie") ?? "";
      const uid = /(?:^|; )uid=([^;]+)/.exec(raw)?.[1] ?? "";
      const sid = /(?:^|; )sid=([^;]+)/.exec(raw)?.[1] ?? (uid ? `sess_${uid}` : "");
      if (!uid) return { headers: new Headers(), response: null };
      return {
        headers: new Headers(),
        response: {
          user: { id: uid, email: `${uid}@example.test` },
          session: { id: sid },
        },
      };
    });
    const { requestSession } = requestSessions({
      auth: { api: { getSession } } as never,
      prisma: fixture.prisma as never,
    });
    const readUserId = async (request: Request) => {
      const session = await requestSession(request);
      return session?.actor.userId ?? null;
    };
    const app = new Hono();
    app.use(
      "*",
      webAliasAccessMiddleware(apex, async () => true, readUserId),
    );
    app.get("/api/v1/models", async (c) => {
      const session = await requestSession(c.req.raw);
      return c.json({ userId: session?.actor.userId ?? null });
    });
    const host = {
      "x-forwarded-host": apex.host,
      host: "api:3001",
      origin: apex.origin,
    };

    const anonymous = await app.request("/api/v1/models", { headers: host });
    expect(anonymous.status).toBe(403);
    expect(getSession).not.toHaveBeenCalled();

    const opened = await app.request("/api/v1/models", {
      headers: { ...host, cookie: `uid=${owner}` },
    });
    expect(opened.status).toBe(200);
    expect(await opened.json()).toEqual({ userId: owner });
    expect(getSession).toHaveBeenCalledTimes(1);

    const guest = await app.request("/api/v1/models", {
      headers: { ...host, cookie: `uid=${secondfire}` },
    });
    expect(guest.status).toBe(403);
    expect(getSession).toHaveBeenCalledTimes(2);

    const unmarked = await app.request("/api/v1/models", {
      headers: { ...host, cookie: `uid=${owner}; sid=sess_missing` },
    });
    expect(unmarked.status).toBe(403);
    expect(getSession).toHaveBeenCalledTimes(3);

    fixture.memberships.get(owner)?.clear();
    const noSpace = await app.request("/api/v1/models", {
      headers: { ...host, cookie: `uid=${owner}` },
    });
    expect(noSpace.status).toBe(403);
    expect(getSession).toHaveBeenCalledTimes(4);
  });

  it("uses a paired computer identity only for its own socket and token removal", async () => {
    const native = { host: apex.host, authorization: `Bearer ${"a".repeat(64)}` };
    const fixture = createMultiSpaceFixture(apex);
    const sessionId = `sess_${owner}`;
    const { requestSession } = requestSessions({
      auth: {
        api: { getSession: async () => ({ headers: new Headers(), response: null }) },
      } as never,
      prisma: {
        ...fixture.prisma,
        userDevice: { findUnique: async () => ({ sessionId, userId: owner }) },
        session: {
          findFirst: async () => ({
            id: sessionId,
            user: { id: owner, email: "owner@example.test" },
          }),
        },
      } as unknown as PrismaClient,
    });
    const readSession = async (request: Request) =>
      (await requestSession(request))?.actor.userId ?? null;
    const app = new Hono();
    app.use(
      "*",
      webAliasAccessMiddleware(apex, async () => true, readSession),
    );
    app.delete("/api/devices/:id", (c) => c.body(null, 204));
    const remove = (id: string) =>
      app.request(`/api/devices/${id}`, { method: "DELETE", headers: native });
    expect((await remove("self")).status).toBe(204);
    expect((await remove("other")).status).toBe(403);
    const connect = (url: string, extra = {}) =>
      new Promise<number>((resolve) => {
        const guarded = wrapUpgradeWithWebAliasDeny(
          () => resolve(101),
          apex,
          async () => true,
          readSession,
        )!;
        guarded(
          { headers: { ...native, ...extra }, url } as IncomingMessage,
          {
            write() {},
            destroy: () => resolve(403),
            end: (response: string) => resolve(Number(response.split(" ")[1])),
          } as unknown as Duplex,
          Buffer.alloc(0),
        );
      });
    expect(await connect("/api/devices/connect")).toBe(101);
    expect(await connect("/api/devices/connect", { cookie: "uid=other" })).toBe(403);
    expect(await connect("/api/voice/live")).toBe(403);
    expect(await connect("/api/devices/connect", { authorization: "Bearer invalid" })).toBe(401);
    fixture.aliasSessionMarkers.clear();
    expect((await remove("self")).status).toBe(403);
    expect(await connect("/api/devices/connect")).toBe(401);
  });

  it("admits a WebSocket upgrade only for a listed canonical account", async () => {
    const fixture = createMultiSpaceFixture(apex);
    fixture.memberships.set(secondfire, new Set([apex.spaceId]));
    fixture.aliasSessionMarkers.set(webAliasSessionMarkerId(`sess_${secondfire}`), {
      value: webAliasSessionMarkerValue(apex, secondfire),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const getSession = vi.fn(async ({ headers }: { headers: Headers }) => {
      const raw = headers.get("cookie") ?? "";
      const uid = /(?:^|; )uid=([^;]+)/.exec(raw)?.[1] ?? "";
      if (!uid) return { headers: new Headers(), response: null };
      return {
        headers: new Headers(),
        response: {
          user: { id: uid, email: `${uid}@example.test` },
          session: { id: `sess_${uid}` },
        },
      };
    });
    const { requestSession } = requestSessions({
      auth: { api: { getSession } } as never,
      prisma: fixture.prisma as never,
    });
    const readUserId = async (request: Request) => {
      const session = await requestSession(request);
      return session?.actor.userId ?? null;
    };
    const upstream = vi.fn(() => {
      expect(currentWebAliasAccess()).toMatchObject({ isCanonicalOrigin: true });
    });
    const guarded = wrapUpgradeWithWebAliasDeny(upstream, apex, async () => true, readUserId)!;
    const upgrade = (cookie?: string) => {
      const sock = { write: vi.fn(), destroy: vi.fn() } as unknown as Duplex;
      guarded(
        {
          headers: {
            host: "api:3001",
            "x-forwarded-host": apex.host,
            ...(cookie ? { cookie } : {}),
          },
          socket: { remoteAddress: "127.0.0.1" },
          url: "/api/voice/live",
        } as unknown as IncomingMessage,
        sock,
        Buffer.alloc(0),
      );
      return sock;
    };

    const anonymous = upgrade();
    await vi.waitFor(() => expect(anonymous.destroy).toHaveBeenCalledOnce());
    expect(getSession).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();

    const guest = upgrade(`uid=${secondfire}`);
    await vi.waitFor(() => expect(guest.destroy).toHaveBeenCalledOnce());
    expect(upstream).not.toHaveBeenCalled();

    const opened = upgrade(`uid=${owner}`);
    await vi.waitFor(() => expect(upstream).toHaveBeenCalledOnce());
    expect(opened.destroy).not.toHaveBeenCalled();

    const secondary: WebAliasAccessConfig = {
      ...ALIAS_CONFIG,
      allowedUserIds: new Set([owner]),
      fullAccessUserIds: new Set([owner]),
    };
    const pinnedUpstream = vi.fn();
    const pinnedRead = vi.fn(async () => owner);
    const pinned = wrapUpgradeWithWebAliasDeny(
      pinnedUpstream,
      secondary,
      async () => true,
      pinnedRead,
    )!;
    const pinnedSock = { write: vi.fn(), destroy: vi.fn() } as unknown as Duplex;
    pinned(
      {
        headers: {
          host: "api:3001",
          "x-forwarded-host": secondary.host,
          cookie: `uid=${owner}`,
        },
        socket: { remoteAddress: "127.0.0.1" },
      } as unknown as IncomingMessage,
      pinnedSock,
      Buffer.alloc(0),
    );
    await vi.waitFor(() => expect(pinnedSock.destroy).toHaveBeenCalledOnce());
    expect(pinnedRead).not.toHaveBeenCalled();
    expect(pinnedUpstream).not.toHaveBeenCalled();
  });
});
