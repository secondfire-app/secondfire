import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { ORPCError, os } from "@orpc/server";
import { BOT_AVATAR_FILE_PATH, CHAT_QUEUE_PATH, PAGE_APP_API_PATH } from "@rakazo/contracts";
import type { WebAliasAccessConfig } from "@rakazo/koala-pilot/web-alias-access";
import {
  assertWebAliasRpcInputAllowed,
  currentWebAliasAccess,
  webAliasSessionMarkerId,
  webAliasSessionMarkerValue,
} from "@rakazo/koala-pilot/web-alias-access";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { mountBotAvatarFiles } from "../bots/bot-avatar-file.js";
import { mountPageAppRoutes } from "../content/page-app-routes.js";
import { mountPageWebApp } from "../content/page-web-app.js";
import { mountRpcRoute } from "../http/rpc-route.js";
import { mountAuthCapabilities } from "./auth-capabilities.js";
import {
  createWebAliasAuthPolicy,
  resolveWebAliasPendingInviteUser,
  resolveWebAliasSession,
  webAliasAccessMiddleware,
  wrapUpgradeWithWebAliasDeny,
} from "./koala-web-alias.js";
import { requestSessions } from "./request-session.js";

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
