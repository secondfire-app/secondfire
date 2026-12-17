import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { createRouterClient, implement, ORPCError } from "@orpc/server";
import { BOT_AVATAR_FILE_PATH, PAGE_APP_API_PATH } from "@rakazo/contracts";
import {
  assertWebAliasRpcInputAllowed,
  currentWebAliasAccess,
  type WebAliasAccessConfig,
} from "@rakazo/koala-pilot/web-alias-access";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountBotAvatarFiles } from "../bots/bot-avatar-file.js";
import { mountPageAppRoutes } from "../content/page-app-routes.js";
import { mountRpcRoute } from "../http/rpc-route.js";
import { mountAuthCapabilities } from "./auth-capabilities.js";
import {
  resolveWebAliasPendingInviteUser,
  resolveWebAliasSession,
  webAliasAccessMiddleware,
  wrapUpgradeWithWebAliasDeny,
} from "./koala-web-alias.js";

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

function createMultiSpaceFixture() {
  const memberships = new Map<string, Set<string>>([
    ["user_owner_test", new Set(["space_alias_test", "space_other_test"])],
    ["user_third_test", new Set(["space_alias_test", "space_other_test"])],
    ["user_invitee_test", new Set()],
  ]);
  const spaceOrgs = new Map<string, string>([
    ["space_alias_test", "org_alias_test"],
    ["space_other_test", "org_other_test"],
  ]);
  let pilotVisible = true;
  let sessionExpired = false;

  const prisma = {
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
    $queryRaw: vi.fn(async () => [{ visible: pilotVisible }]),
  };

  return {
    prisma,
    memberships,
    setPilotVisible: (value: boolean) => {
      pilotVisible = value;
    },
    setSessionExpired: (value: boolean) => {
      sessionExpired = value;
    },
    isSessionExpired: () => sessionExpired,
  };
}

describe("web-alias-access HTTP middleware, RPC, SSE stillAuthorized, direct resources, and canonical equivalence", () => {
  it("enforces default-deny HTTP surfaces and Bearer rejection on alias while keeping canonical intact", async () => {
    const app = new Hono();
    app.use("*", webAliasAccessMiddleware(ALIAS_CONFIG, async () => true));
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

    const aliasHeaders = { "x-forwarded-host": "alias.example.test", host: "api:3001" };
    const canonicalHeaders = { "x-forwarded-host": "canonical.example.test", host: "api:3001" };

    // Capabilities on alias: password only, no passkey/emailCode/signup
    const aliasCap = await app.request("/api/auth/capabilities", { headers: aliasHeaders });
    expect(aliasCap.status).toBe(200);
    await expect(aliasCap.json()).resolves.toMatchObject({
      passwordAuth: true,
      emailCode: false,
      registrationOpen: false,
      passkeyRpId: null,
      providers: [],
    });

    // Capabilities on canonical: unchanged
    const canonicalCap = await app.request("/api/auth/capabilities", { headers: canonicalHeaders });
    expect(canonicalCap.status).toBe(200);
    await expect(canonicalCap.json()).resolves.toMatchObject({
      passwordAuth: true,
      emailCode: true,
      passkeyRpId: "canonical.example.test",
    });

    // Excluded surfaces denied on alias, open on canonical
    for (const [method, path] of [
      ["GET", "/api/shared-pages/tok_1"],
      ["GET", "/api/account/export"],
      ["POST", "/api/v1/bots/bot_1/tasks"],
      ["POST", "/api/user-devices/pair"],
      ["POST", "/api/webhooks/hook_1"],
    ] as const) {
      const aliasRes = await app.request(path, { method, headers: aliasHeaders });
      expect(aliasRes.status, `${method} ${path} on alias`).toBe(403);
      const canonicalRes = await app.request(path, { method, headers: canonicalHeaders });
      expect(canonicalRes.status, `${method} ${path} on canonical`).toBe(200);
    }

    // Bearer tokens rejected on alias
    const bearerRes = await app.request("/api/auth/capabilities", {
      headers: { ...aliasHeaders, authorization: "Bearer some-token" },
    });
    expect(bearerRes.status).toBe(403);
  });

  it("scopes multi-space user on alias, rejects third user, revokes mid-stream SSE, and enforces pending-invite-only RPC", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const fixture = createMultiSpaceFixture();
    let capturedStillAuthorized: (() => Promise<boolean>) | undefined;

    const app = new Hono();
    app.use("*", webAliasAccessMiddleware(ALIAS_CONFIG, async () => true));

    const requestSession = async (request: Request) => {
      if (fixture.isSessionExpired()) return null;
      const cookieUser = request.headers.get("cookie")?.replace("uid=", "").trim();
      if (!cookieUser) return null;
      const session = {
        user: { id: cookieUser, email: `${cookieUser}@example.test`, emailVerified: true },
        session: { id: `sess_${cookieUser}` },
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
        return resolved ? { actor: resolved.actor, sessionId: session.session.id, spacePaused: false } : null;
      }
      const userSpaces = fixture.memberships.get(cookieUser) ?? new Set<string>();
      const chosen = requestedSpace
        ? userSpaces.has(requestedSpace)
          ? requestedSpace
          : null
        : [...userSpaces][0] ?? null;
      if (!chosen) return null;
      return {
        actor: {
          userId: cookieUser,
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
      const cookieUser = request.headers.get("cookie")?.replace("uid=", "").trim();
      if (!cookieUser) return null;
      return resolveWebAliasPendingInviteUser(
        request,
        {
          user: { id: cookieUser, email: `${cookieUser}@example.test`, emailVerified: true },
          session: { id: `sess_${cookieUser}` },
        },
        alias,
      );
    };

    // Minimal oRPC router exercising member procedures, SSE stillAuthorized, and pending-invite procedures
    const { oc } = await import("@orpc/contract");
    const z = await import("zod");
    const miniContract = {
      bootstrap: oc.input(z.object({ spaceId: z.string().optional() }).optional()).output(z.object({ spaceId: z.string() })),
      spaces: {
        create: oc.input(z.object({ name: z.string() })).output(z.object({ ok: z.boolean() })),
      },
      organizations: {
        invitations: {
          preview: oc.input(z.object({ invitationId: z.string() })).output(z.object({ ok: z.boolean(), userId: z.string() })),
        },
      },
    };
    const os = implement(miniContract).$context<{
      actor: { userId: string; spaceId: string } | null;
      pendingAliasUser?: { userId: string };
      stillAuthorized?: () => Promise<boolean>;
    }>();
    const miniRouter = os.router({
      bootstrap: os.bootstrap.handler(({ context, input }) => {
        const alias = currentWebAliasAccess();
        if (alias) assertWebAliasRpcInputAllowed(input, alias);
        if (!context.actor) throw new ORPCError("UNAUTHORIZED");
        capturedStillAuthorized = context.stillAuthorized;
        return { spaceId: context.actor.spaceId };
      }),
      spaces: {
        create: os.spaces.create.handler(({ context }) => {
          if (!context.actor) throw new ORPCError("UNAUTHORIZED");
          return { ok: true };
        }),
      },
      organizations: {
        invitations: {
          preview: os.organizations.invitations.preview.handler(({ context }) => {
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

    // 1. Multi-space owner on alias gets ONLY space_alias_test
    const aliasBoot = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_owner_test" },
      body: JSON.stringify({ json: {} }),
    });
    expect(aliasBoot.status).toBe(200);
    await expect(aliasBoot.json()).resolves.toEqual({ json: { spaceId: "space_alias_test" } });

    // 2. Multi-space owner selecting other space via header on alias -> 403
    const aliasOtherHeader = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...aliasOrigin,
        cookie: "uid=user_owner_test",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(aliasOtherHeader.status).toBe(403);

    // 3. Multi-space owner passing other spaceId in RPC input on alias -> 403
    const aliasOtherParam = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_owner_test" },
      body: JSON.stringify({ json: { spaceId: "space_other_test" } }),
    });
    expect(aliasOtherParam.status).toBe(403);

    // 4. Multi-space owner trying spaces.create on alias -> 403
    const aliasCreateSpace = await app.request("/rpc/spaces/create", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_owner_test" },
      body: JSON.stringify({ json: { name: "New" } }),
    });
    expect(aliasCreateSpace.status).toBe(403);

    // 5. Same owner on canonical origin retains access to space_other_test and spaces.create
    const canonicalOther = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: {
        ...canonicalOrigin,
        cookie: "uid=user_owner_test",
        "x-rakazo-space-id": "space_other_test",
      },
      body: JSON.stringify({ json: {} }),
    });
    expect(canonicalOther.status).toBe(200);
    await expect(canonicalOther.json()).resolves.toEqual({ json: { spaceId: "space_other_test" } });

    // 6. Third user (not in allowedUserIds) with pre-existing session -> rejected on alias
    const thirdUserRes = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_third_test" },
      body: JSON.stringify({ json: {} }),
    });
    expect(thirdUserRes.status).toBe(401);

    // 7. Mid-stream SSE stillAuthorized: true while member, false after revocation, false after expiry
    expect(capturedStillAuthorized).toBeDefined();
    await expect(capturedStillAuthorized!()).resolves.toBe(true);
    fixture.memberships.get("user_owner_test")!.delete("space_alias_test");
    await expect(capturedStillAuthorized!()).resolves.toBe(false);
    fixture.memberships.get("user_owner_test")!.add("space_alias_test");
    await expect(capturedStillAuthorized!()).resolves.toBe(true);
    fixture.setSessionExpired(true);
    await expect(capturedStillAuthorized!()).resolves.toBe(false);
    fixture.setSessionExpired(false);

    // 8. Invitee without membership: can ONLY preview/accept invite, refused on bootstrap
    const inviteeBoot = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_invitee_test" },
      body: JSON.stringify({ json: {} }),
    });
    expect(inviteeBoot.status).toBe(401);

    const inviteePreview = await app.request("/rpc/organizations/invitations/preview", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_invitee_test" },
      body: JSON.stringify({ json: { invitationId: "inv_1" } }),
    });
    expect(inviteePreview.status).toBe(200);
    await expect(inviteePreview.json()).resolves.toEqual({
      json: { ok: true, userId: "user_invitee_test" },
    });

    // 9. After membership in space_alias_test is granted, invitee can access bootstrap
    fixture.memberships.get("user_invitee_test")!.add("space_alias_test");
    const inviteeBootAfter = await app.request("/rpc/bootstrap", {
      method: "POST",
      headers: { ...aliasOrigin, cookie: "uid=user_invitee_test" },
      body: JSON.stringify({ json: {} }),
    });
    expect(inviteeBootAfter.status).toBe(200);
    await expect(inviteeBootAfter.json()).resolves.toEqual({ json: { spaceId: "space_alias_test" } });

    // Silence unused import lint if needed
    expect(createRouterClient).toBeDefined();
  });

  it("checks direct resource Space binding (bot avatars, page-app) and denies WebSocket upgrades on alias", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const fixture = createMultiSpaceFixture();
    const app = new Hono();
    app.use("*", webAliasAccessMiddleware(ALIAS_CONFIG, async () => true));
    mountBotAvatarFiles(
      app,
      fixture.prisma as never,
      async (req) => req.headers.get("cookie")?.replace("uid=", "").trim() || undefined,
    );
    mountPageAppRoutes(
      app,
      { prisma: fixture.prisma, sessionActor: async () => null } as never,
      () => "127.0.0.1",
    );

    const aliasHeaders = {
      "x-forwarded-host": "alias.example.test",
      host: "api:3001",
      cookie: "uid=user_owner_test",
    };

    // Bot avatar for foreign Space on alias -> 404 even without Space header
    const foreignAvatar = await app.request(
      `${BOT_AVATAR_FILE_PATH}/space_other_test/bot_1/ver1`,
      { headers: aliasHeaders },
    );
    expect(foreignAvatar.status).toBe(404);

    // Bot avatar for third user on alias -> 404
    const thirdAvatar = await app.request(
      `${BOT_AVATAR_FILE_PATH}/space_alias_test/bot_1/ver1`,
      { headers: { ...aliasHeaders, cookie: "uid=user_third_test" } },
    );
    expect(thirdAvatar.status).toBe(404);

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
});
