import { createHmac } from "node:crypto";
import type { TransactionalEmail } from "@secondfire/adapter-kit";
import { IDENTITY_CONFIRMATION_REQUIRED } from "@secondfire/contracts";
import type * as Db from "@secondfire/db";
import { describe, expect, it, vi } from "vitest";
import type { WebAliasAuthPolicy } from "./index.js";
import { createAuth } from "./index.js";

// Exercise Better Auth's real routing, JWT signing, verification and session hooks
// with its official offline memory adapter. Only persistence is in-memory.
vi.mock("better-auth/adapters/prisma", async () => {
  const { memoryAdapter } = await import("better-auth/adapters/memory");
  return {
    prismaAdapter: (prisma: { authData: Record<string, { id?: unknown }[]> }) => {
      const factory = memoryAdapter(prisma.authData);
      return (options: Parameters<typeof factory>[0]) => {
        const adapter = factory(options);
        return {
          ...adapter,
          create: (async (input: { model: string; data: { id?: unknown } }) => {
            const id = input.data.id;
            if (id !== undefined && prisma.authData[input.model]?.some((row) => row.id === id)) {
              throw new Error("duplicate key");
            }
            return adapter.create(input as never);
          }) as typeof adapter.create,
        };
      };
    },
  };
});

vi.mock("@secondfire/db", async (original) => ({
  ...(await original<typeof Db>()),
  bootstrapSessionSpace: vi.fn(async () => ({ spaceId: "space-1" })),
  leaveInvitedSpaces: vi.fn(async () => ({ ownedOrganizationIds: [] })),
  recordSecurityEvent: vi.fn(async () => undefined),
}));

const AUTH_SECRET = "offline-change-email-secret-at-least-32-chars";
const BASE_URL = "https://auth.example.test";
const WEB_ORIGIN = "https://app.example.test";
const ALIAS_ORIGIN = "https://alias.example.test";
const CANONICAL_APEX_ORIGIN = "https://apex.example.test";
const TRANSITION_ORIGIN = "https://legacy.example.test";

const CANONICAL_ACCOUNT_PATHS = new Set([
  "/sign-in/email",
  "/get-session",
  "/sign-out",
  "/account-security",
  "/confirm-identity",
  "/change-email",
  "/verify-email",
  "/request-password-reset",
  "/reset-password/:token",
  "/reset-password",
]);

function createFixture({
  emailChangeEnabled = true,
  delivery = true,
  aliasActive = false,
  canonicalRestricted = false,
}: {
  emailChangeEnabled?: boolean;
  delivery?: boolean;
  aliasActive?: boolean;
  canonicalRestricted?: boolean;
} = {}) {
  const data: Record<string, Record<string, unknown>[]> = {
    user: [],
    account: [],
    session: [],
    verification: [],
    passkey: [],
  };
  const messages: TransactionalEmail[] = [];
  const members = new Set<string>();
  const admittedUserIds = new Set<string>();
  let currentAliasActive = aliasActive;
  let currentTransitionOrigin: string | null = null;
  const activeBaseUrl = canonicalRestricted ? CANONICAL_APEX_ORIGIN : BASE_URL;
  const activeWebOrigin = canonicalRestricted ? CANONICAL_APEX_ORIGIN : WEB_ORIGIN;

  const prisma = {
    authData: data,
    $executeRaw: vi.fn(async () => 0),
    $transaction: vi.fn(
      async (run: ((tx: typeof prisma) => Promise<unknown>) | Promise<unknown>[]) =>
        Array.isArray(run) ? Promise.all(run) : run(prisma),
    ),
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        const user = data.user!.find((row) => row.id === where.id || row.email === where.email);
        return user ? { locale: user.locale ?? null } : null;
      }),
    },
    spaceMember: {
      findFirst: vi.fn(async ({ where }: { where: { userId: string } }) =>
        members.has(where.userId) ? { id: `sm_${where.userId}` } : null,
      ),
    },
    verification: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    oauthConsent: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    oauthRefreshToken: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    oauthAccessToken: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    pageApp: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  };

  const webAliasAccess: WebAliasAuthPolicy = {
    current: () =>
      currentAliasActive
        ? canonicalRestricted
          ? {
              origin: CANONICAL_APEX_ORIGIN,
              host: "apex.example.test",
              organizationId: "org_sf_fake",
              spaceId: "space_sf_fake",
              allowedUserIds: admittedUserIds,
              isCanonicalOrigin: true,
            }
          : {
              origin: ALIAS_ORIGIN,
              host: "alias.example.test",
              organizationId: "org_alias_test",
              spaceId: "space_alias_test",
              allowedUserIds: new Set(data.user!.map((u) => String(u.id))),
            }
        : null,
    currentTransitionOrigin: () => currentTransitionOrigin,
    isAuthPathAllowed: (path, cfg) =>
      cfg?.isCanonicalOrigin === true
        ? CANONICAL_ACCOUNT_PATHS.has(path)
        : path === "/sign-in/email" || path === "/get-session" || path === "/sign-out",
    sessionMarkerId: (sessionId) => `web-alias-session:${sessionId}`,
    sessionMarkerValue: (cfg, userId) =>
      `${cfg.host}:${cfg.organizationId}:${cfg.spaceId}:${userId}`,
    isUserAdmitted: async (user, cfg) =>
      cfg.isCanonicalOrigin === true ? admittedUserIds.has(user.id) : true,
  };

  const auth = createAuth(prisma as never, {
    secret: AUTH_SECRET,
    baseURL: activeBaseUrl,
    webOrigin: activeWebOrigin,
    extraOrigins: canonicalRestricted ? [TRANSITION_ORIGIN] : [ALIAS_ORIGIN],
    signupsEnabled: "true",
    signupAllowlist: "",
    emailChangeEnabled,
    webAliasAccess,
    email: delivery
      ? {
          describe: () => ({
            id: "offline-email",
            contractVersion: "1",
            adapterVersion: "1",
            capabilities: { transactional: true },
          }),
          send: async (msg) => {
            messages.push(msg);
          },
        }
      : undefined,
  });

  function cookieFrom(response: Response): string {
    const raw = response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
    return raw
      .map((entry) => entry.split(";")[0]?.trim())
      .filter(Boolean)
      .join("; ");
  }

  async function request(
    path: string,
    options: {
      method?: string;
      body?: Record<string, unknown>;
      cookie?: string;
      origin?: string;
    } = {},
  ) {
    const method = options.method ?? (options.body ? "POST" : "GET");
    const headers = new Headers();
    if (options.body) headers.set("content-type", "application/json");
    if (options.cookie) headers.set("cookie", options.cookie);
    if (method !== "GET") headers.set("origin", options.origin ?? activeWebOrigin);
    return auth.handler(
      new Request(`${activeBaseUrl}/api/auth${path}`, {
        method,
        headers,
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      }),
    );
  }

  async function createAccount(
    email: string,
    password = "TestPassword123!",
    { verified = true, locale = "it" }: { verified?: boolean; locale?: string } = {},
  ) {
    const signUp = await request("/sign-up/email", {
      body: { email, password, name: email.split("@")[0] ?? "User" },
    });
    expect(signUp.status).toBe(200);
    const created = (await signUp.json()) as { user: { id: string; email: string } };
    const row = data.user!.find((u) => u.id === created.user.id)!;
    row.emailVerified = verified;
    row.locale = locale;
    members.add(created.user.id);
    messages.length = 0;
    const signIn = await request("/sign-in/email", { body: { email, password } });
    expect(signIn.status).toBe(200);
    return {
      userId: created.user.id,
      email,
      password,
      cookie: cookieFrom(signIn),
    };
  }

  function extractVerifyLink(msg: TransactionalEmail): URL {
    const match = (msg.html ?? "").match(
      /https:\/\/auth\.example\.test\/api\/auth\/verify-email[^"<\s]+/,
    );
    expect(match).toBeTruthy();
    return new URL(match![0].replaceAll("&amp;", "&"));
  }

  return {
    auth,
    data,
    messages,
    admittedUserIds,
    request,
    cookieFrom,
    createAccount,
    extractVerifyLink,
    setAliasActive: (value: boolean) => {
      currentAliasActive = value;
    },
    setTransitionOrigin: (value: string | null) => {
      currentTransitionOrigin = value;
    },
  };
}

describe("koala change-email flow", () => {
  it("stays disabled unless both opt-in flag and email transport are configured", async () => {
    for (const cfg of [
      { emailChangeEnabled: false, delivery: true },
      { emailChangeEnabled: true, delivery: false },
      { emailChangeEnabled: false, delivery: false },
    ]) {
      const fx = createFixture(cfg);
      const user = await fx.createAccount("alice@example.test");
      const sec = await fx.request("/account-security", { cookie: user.cookie });
      expect(sec.status).toBe(200);
      expect(await sec.json()).toMatchObject({ emailChangeEnabled: false });

      const confirm = await fx.request("/confirm-identity", {
        body: { password: user.password },
        cookie: user.cookie,
      });
      expect(confirm.status).toBe(200);

      const res = await fx.request("/change-email", {
        body: { newEmail: "alice-new@example.test" },
        cookie: user.cookie,
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "CHANGE_EMAIL_DISABLED" });
      expect(fx.messages).toHaveLength(0);
    }
  });

  it("never enables updateEmailWithoutVerification even for unverified accounts", async () => {
    const fx = createFixture({ emailChangeEnabled: true, delivery: true });
    const user = await fx.createAccount("unverified@example.test", "TestPassword123!", {
      verified: false,
    });
    await fx.request("/confirm-identity", {
      body: { password: user.password },
      cookie: user.cookie,
    });

    const res = await fx.request("/change-email", {
      body: { newEmail: "unverified-new@example.test" },
      cookie: user.cookie,
    });
    expect(res.status).toBe(200);
    expect(fx.messages).toHaveLength(1);
    expect(fx.messages[0]?.to).toBe("unverified-new@example.test");

    // Email MUST remain unchanged until the verification link is confirmed.
    const stored = fx.data.user!.find((u) => u.id === user.userId)!;
    expect(stored.email).toBe("unverified@example.test");
  });

  it("enforces server-side recent identity confirmation bound to the calling session", async () => {
    const fx = createFixture();
    const user = await fx.createAccount("alice@example.test");
    const secondSignIn = await fx.request("/sign-in/email", {
      body: { email: user.email, password: user.password },
    });
    const session2Cookie = fx.cookieFrom(secondSignIn);

    // Without confirmation, direct API call is rejected by the server.
    const blocked = await fx.request("/change-email", {
      body: { newEmail: "alice-new@example.test" },
      cookie: user.cookie,
    });
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ code: IDENTITY_CONFIRMATION_REQUIRED });
    expect(fx.messages).toHaveLength(0);

    // Confirming identity in Session 1 does NOT authorize Session 2.
    const confirm = await fx.request("/confirm-identity", {
      body: { password: user.password },
      cookie: user.cookie,
    });
    expect(confirm.status).toBe(200);

    const session2Blocked = await fx.request("/change-email", {
      body: { newEmail: "alice-new@example.test" },
      cookie: session2Cookie,
    });
    expect(session2Blocked.status).toBe(403);
    expect(await session2Blocked.json()).toMatchObject({ code: IDENTITY_CONFIRMATION_REQUIRED });
    expect(fx.messages).toHaveLength(0);

    // Session 1 succeeds and sends localized verification email to the new address.
    const allowed = await fx.request("/change-email", {
      body: { newEmail: "alice-new@example.test", callbackURL: "/app?settings=general" },
      cookie: user.cookie,
    });
    expect(allowed.status).toBe(200);
    expect(fx.messages).toHaveLength(1);
    expect(fx.messages[0]?.to).toBe("alice-new@example.test");
    expect(fx.messages[0]?.subject).toContain("nuovo indirizzo email");
  });

  it("preserves access until verification, then updates email keeping ID and verified status", async () => {
    const fx = createFixture();
    const user = await fx.createAccount("alice@example.test");
    const sec = await fx.request("/account-security", { cookie: user.cookie });
    expect(await sec.json()).toMatchObject({ emailChangeEnabled: true });

    await fx.request("/confirm-identity", {
      body: { password: user.password },
      cookie: user.cookie,
    });
    const changeRes = await fx.request("/change-email", {
      body: { newEmail: "alice.updated@example.test", callbackURL: "/app?settings=general" },
      cookie: user.cookie,
    });
    expect(changeRes.status).toBe(200);
    expect(fx.messages).toHaveLength(1);

    // Before clicking the link: old email still works, new email does not.
    const beforeOldSignIn = await fx.request("/sign-in/email", {
      body: { email: "alice@example.test", password: user.password },
    });
    expect(beforeOldSignIn.status).toBe(200);
    const beforeNewSignIn = await fx.request("/sign-in/email", {
      body: { email: "alice.updated@example.test", password: user.password },
    });
    expect(beforeNewSignIn.status).toBe(401);

    // Click the verification link while signed in as the same user.
    const link = fx.extractVerifyLink(fx.messages[0]!);
    expect(link.searchParams.get("callbackURL")).toBe(`${WEB_ORIGIN}/app?settings=general`);
    const verifyRes = await fx.request(`/verify-email${link.search}`, { cookie: user.cookie });
    expect(verifyRes.status).toBe(302);
    expect(verifyRes.headers.get("location")).toBe(`${WEB_ORIGIN}/app?settings=general`);

    // User ID and verified status are preserved; email is updated.
    const stored = fx.data.user!.find((u) => u.id === user.userId)!;
    expect(stored.id).toBe(user.userId);
    expect(stored.email).toBe("alice.updated@example.test");
    expect(stored.emailVerified).toBe(true);

    // New email signs in with the same password; old email no longer signs in.
    const afterNewSignIn = await fx.request("/sign-in/email", {
      body: { email: "alice.updated@example.test", password: user.password },
    });
    expect(afterNewSignIn.status).toBe(200);
    const afterOldSignIn = await fx.request("/sign-in/email", {
      body: { email: "alice@example.test", password: user.password },
    });
    expect(afterOldSignIn.status).toBe(401);
  });

  it("handles request-time and verification-time (TOCTOU) email collisions without corrupting accounts", async () => {
    const fx = createFixture();
    const alice = await fx.createAccount("alice@example.test");
    const bob = await fx.createAccount("bob@example.test");

    await fx.request("/confirm-identity", {
      body: { password: alice.password },
      cookie: alice.cookie,
    });

    // Request-time collision: returns 200 anti-enumeration without sending email or changing state.
    const reqCollision = await fx.request("/change-email", {
      body: { newEmail: "bob@example.test" },
      cookie: alice.cookie,
    });
    expect(reqCollision.status).toBe(200);
    expect(fx.messages).toHaveLength(0);
    expect(fx.data.user!.find((u) => u.id === alice.userId)?.email).toBe("alice@example.test");
    expect(fx.data.user!.find((u) => u.id === bob.userId)?.email).toBe("bob@example.test");

    // Verification-time TOCTOU collision: target becomes taken after request was issued.
    const pendingRes = await fx.request("/change-email", {
      body: { newEmail: "shared-target@example.test", callbackURL: "/app?settings=general" },
      cookie: alice.cookie,
    });
    expect(pendingRes.status).toBe(200);
    const link = fx.extractVerifyLink(fx.messages[0]!);

    // Another account claims shared-target@example.test before Alice clicks the link.
    await fx.createAccount("shared-target@example.test");

    const verifyCollision = await fx.request(`/verify-email${link.search}`, {
      cookie: alice.cookie,
    });
    expect(verifyCollision.status).toBe(302);
    expect(verifyCollision.headers.get("location")).toBe(
      `${WEB_ORIGIN}/app?settings=general&error=EMAIL_ALREADY_EXISTS`,
    );
    expect(fx.data.user!.find((u) => u.id === alice.userId)?.email).toBe("alice@example.test");
  });

  it("blocks token replay (even after reverting email) and rejects expired tokens", async () => {
    const fx = createFixture();
    const alice = await fx.createAccount("alice@example.test");
    await fx.request("/confirm-identity", {
      body: { password: alice.password },
      cookie: alice.cookie,
    });

    await fx.request("/change-email", {
      body: { newEmail: "alice-2@example.test", callbackURL: "/app?settings=general" },
      cookie: alice.cookie,
    });
    const firstLink = fx.extractVerifyLink(fx.messages[0]!);

    const firstVerify = await fx.request(`/verify-email${firstLink.search}`, {
      cookie: alice.cookie,
    });
    expect(firstVerify.status).toBe(302);
    expect(firstVerify.headers.get("location")).toBe(`${WEB_ORIGIN}/app?settings=general`);

    // Immediate replay fails.
    const immediateReplay = await fx.request(`/verify-email${firstLink.search}`, {
      cookie: alice.cookie,
    });
    expect(immediateReplay.status).toBe(302);
    expect(immediateReplay.headers.get("location")).toBe(
      `${WEB_ORIGIN}/app?settings=general&error=INVALID_TOKEN`,
    );

    // Even if Alice changes back to alice@example.test, replaying the first link STILL fails!
    fx.messages.length = 0;
    await fx.request("/change-email", {
      body: { newEmail: "alice@example.test", callbackURL: "/app?settings=general" },
      cookie: alice.cookie,
    });
    const revertLink = fx.extractVerifyLink(fx.messages[0]!);
    const revertVerify = await fx.request(`/verify-email${revertLink.search}`, {
      cookie: alice.cookie,
    });
    expect(revertVerify.status).toBe(302);
    expect(revertVerify.headers.get("location")).toBe(`${WEB_ORIGIN}/app?settings=general`);
    expect(fx.data.user!.find((u) => u.id === alice.userId)?.email).toBe("alice@example.test");

    const replayAfterRevert = await fx.request(`/verify-email${firstLink.search}`, {
      cookie: alice.cookie,
    });
    expect(replayAfterRevert.status).toBe(302);
    expect(replayAfterRevert.headers.get("location")).toBe(
      `${WEB_ORIGIN}/app?settings=general&error=INVALID_TOKEN`,
    );
    expect(fx.data.user!.find((u) => u.id === alice.userId)?.email).toBe("alice@example.test");

    // Expired JWT is rejected with TOKEN_EXPIRED, and refuses untrusted callbackURL.
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(
      JSON.stringify({
        email: "alice@example.test",
        updateTo: "alice-expired@example.test",
        requestType: "change-email-verification",
        userId: alice.userId,
        exp: Math.floor(Date.now() / 1000) - 60,
      }),
    ).toString("base64url");
    const sig = createHmac("sha256", AUTH_SECRET).update(`${header}.${body}`).digest("base64url");
    const expiredToken = `${header}.${body}.${sig}`;

    const expiredRes = await fx.request(
      `/verify-email?token=${encodeURIComponent(expiredToken)}&callbackURL=${encodeURIComponent(`${WEB_ORIGIN}/app?settings=general`)}`,
      { cookie: alice.cookie },
    );
    expect(expiredRes.status).toBe(302);
    expect(expiredRes.headers.get("location")).toBe(
      `${WEB_ORIGIN}/app?settings=general&error=TOKEN_EXPIRED`,
    );

    const expiredUntrusted = await fx.request(
      `/verify-email?token=${encodeURIComponent(expiredToken)}&callbackURL=${encodeURIComponent("https://evil.example.test/steal")}`,
      { cookie: alice.cookie },
    );
    expect(expiredUntrusted.status).toBe(403);
  });

  it("refuses verification when a different user session clicks the link without burning the token", async () => {
    const fx = createFixture();
    const alice = await fx.createAccount("alice@example.test");
    const bob = await fx.createAccount("bob@example.test");

    await fx.request("/confirm-identity", {
      body: { password: alice.password },
      cookie: alice.cookie,
    });
    await fx.request("/change-email", {
      body: { newEmail: "alice-new@example.test", callbackURL: "/app?settings=general" },
      cookie: alice.cookie,
    });
    const link = fx.extractVerifyLink(fx.messages[0]!);

    // Bob's signed-in session clicks Alice's verification link -> refused.
    const wrongSessionRes = await fx.request(`/verify-email${link.search}`, {
      cookie: bob.cookie,
    });
    expect(wrongSessionRes.status).toBe(302);
    expect(wrongSessionRes.headers.get("location")).toBe(
      `${WEB_ORIGIN}/app?settings=general&error=INVALID_USER`,
    );
    expect(fx.data.user!.find((u) => u.id === alice.userId)?.email).toBe("alice@example.test");
    expect(fx.data.user!.find((u) => u.id === bob.userId)?.email).toBe("bob@example.test");

    // Alice can still complete her own verification because Bob did not burn the token.
    const aliceVerify = await fx.request(`/verify-email${link.search}`, { cookie: alice.cookie });
    expect(aliceVerify.status).toBe(302);
    expect(aliceVerify.headers.get("location")).toBe(`${WEB_ORIGIN}/app?settings=general`);
    expect(fx.data.user!.find((u) => u.id === alice.userId)?.email).toBe("alice-new@example.test");
  });

  it("rejects unsafe redirect targets and restricted web alias origins", async () => {
    const fx = createFixture();
    const alice = await fx.createAccount("alice@example.test");
    await fx.request("/confirm-identity", {
      body: { password: alice.password },
      cookie: alice.cookie,
    });

    for (const badCallback of [
      "https://evil.example.test/phish",
      `${ALIAS_ORIGIN}/app?settings=general`,
      "//evil.example.test/path",
      "/\\evil.example.test",
      "javascript:alert(1)",
      "rakazo://settings",
    ]) {
      const res = await fx.request("/change-email", {
        body: { newEmail: "alice-new@example.test", callbackURL: badCallback },
        cookie: alice.cookie,
      });
      expect(res.status, badCallback).toBe(403);
      expect(await res.json()).toMatchObject({ code: "INVALID_CALLBACK_URL" });
    }
    expect(fx.messages).toHaveLength(0);

    // Even if someone tampers with callbackURL on the verification link, verify-email refuses it.
    await fx.request("/change-email", {
      body: { newEmail: "alice-new@example.test", callbackURL: "/app?settings=general" },
      cookie: alice.cookie,
    });
    const link = fx.extractVerifyLink(fx.messages[0]!);
    for (const badCallback of [
      "https://evil.example.test/steal",
      `${ALIAS_ORIGIN}/app?settings=general`,
    ]) {
      const tampered = new URL(link.href);
      tampered.searchParams.set("callbackURL", badCallback);
      const res = await fx.request(`/verify-email${tampered.search}`, { cookie: alice.cookie });
      expect(res.status, badCallback).toBe(403);
    }
    expect(fx.data.user!.find((u) => u.id === alice.userId)?.email).toBe("alice@example.test");

    // On the restricted web alias, change-email, verify-email, confirm-identity, and account-security are forbidden.
    fx.setAliasActive(true);
    for (const [path, method, body] of [
      ["/change-email", "POST", { newEmail: "alice-alias@example.test" }],
      ["/confirm-identity", "POST", { password: alice.password }],
      ["/account-security", "GET", undefined],
      [`/verify-email${link.search}`, "GET", undefined],
    ] as const) {
      const res = await fx.request(path, {
        method,
        body: body as Record<string, unknown> | undefined,
        cookie: alice.cookie,
        origin: ALIAS_ORIGIN,
      });
      expect(res.status, path).toBe(403);
    }
  });

  it("rejects invalid destination email addresses", async () => {
    const fx = createFixture();
    const alice = await fx.createAccount("alice@example.test");
    await fx.request("/confirm-identity", {
      body: { password: alice.password },
      cookie: alice.cookie,
    });

    for (const badEmail of [
      "alice@example.test",
      "ALICE@EXAMPLE.TEST",
      "bot@messaging.invalid",
      "not-an-email",
      "alice@localhost",
      "alice@example.test\r\nBcc:evil@example.test",
      " alice@example.test",
      `${"a".repeat(250)}@example.test`,
    ]) {
      const res = await fx.request("/change-email", {
        body: { newEmail: badEmail },
        cookie: alice.cookie,
      });
      expect(res.status, badEmail).toBe(400);
    }
    expect(fx.messages).toHaveLength(0);
  });

  it("allows verified email change and password recovery only for admitted identities on canonical restricted apex with apex-only links", async () => {
    const fx = createFixture({ canonicalRestricted: true, aliasActive: false });
    const alice = await fx.createAccount("alice@example.test");
    const bob = await fx.createAccount("bob@example.test");
    fx.admittedUserIds.add(alice.userId);
    fx.setAliasActive(true);

    // Sign in as admitted user on canonical apex to obtain an apex-bound session
    const signInRes = await fx.request("/sign-in/email", {
      body: { email: "alice@example.test", password: alice.password },
      origin: CANONICAL_APEX_ORIGIN,
    });
    expect(signInRes.status).toBe(200);
    const apexCookie = fx.cookieFrom(signInRes);

    // 1. Account security reports emailChangeEnabled: true for admitted identity
    const secRes = await fx.request("/account-security", { cookie: apexCookie });
    expect(secRes.status).toBe(200);
    await expect(secRes.json()).resolves.toMatchObject({ emailChangeEnabled: true });

    // 2. Email change requires recent identity confirmation and rejects external callbacks
    const unconfirmed = await fx.request("/change-email", {
      body: { newEmail: "alice-new@example.test" },
      cookie: apexCookie,
    });
    expect(unconfirmed.status).toBe(403);
    await expect(unconfirmed.json()).resolves.toMatchObject({
      code: IDENTITY_CONFIRMATION_REQUIRED,
    });

    const confirmRes = await fx.request("/confirm-identity", {
      body: { password: alice.password },
      cookie: apexCookie,
    });
    expect(confirmRes.status).toBe(200);

    const badCallback = await fx.request("/change-email", {
      body: { newEmail: "alice-new@example.test", callbackURL: "https://evil.example.test/steal" },
      cookie: apexCookie,
    });
    expect(badCallback.status).toBe(403);
    expect(fx.messages).toHaveLength(0);

    // Valid email change emits link strictly on canonical apex
    const changeRes = await fx.request("/change-email", {
      body: { newEmail: "alice-new@example.test" },
      cookie: apexCookie,
    });
    expect(changeRes.status).toBe(200);
    expect(fx.messages).toHaveLength(1);
    const verifyMatch = fx.messages[0]!.text.match(
      /https:\/\/apex\.example\.test\/api\/auth\/verify-email[^\s]+/,
    );
    expect(verifyMatch).toBeTruthy();
    const verifyUrl = new URL(verifyMatch![0]!);
    expect(verifyUrl.origin).toBe(CANONICAL_APEX_ORIGIN);
    expect(new URL(verifyUrl.searchParams.get("callbackURL")!).origin).toBe(CANONICAL_APEX_ORIGIN);

    // Non-change-email verification token is refused on canonical restricted apex
    const nonChangeVerify = await fx.request("/verify-email?token=not-a-change-email-jwt", {
      cookie: apexCookie,
    });
    expect(nonChangeVerify.status).toBe(403);

    // Completing verification updates email while preserving user ID and emailVerified
    const verifyRes = await fx.request(`/verify-email${verifyUrl.search}`, { cookie: apexCookie });
    expect(verifyRes.status).toBe(302);
    expect(verifyRes.headers.get("location")).toBe(`${CANONICAL_APEX_ORIGIN}/app?settings=general`);
    const updatedAlice = fx.data.user!.find((u) => u.id === alice.userId);
    expect(updatedAlice?.email).toBe("alice-new@example.test");
    expect(updatedAlice?.emailVerified).toBe(true);

    // 3. Password recovery: rejects external redirectTo, sends apex-only link for admitted user,
    //    and silently drops requests for excluded user without emitting email or token.
    const badResetRedirect = await fx.request("/request-password-reset", {
      body: { email: "alice-new@example.test", redirectTo: "https://evil.example.test/reset" },
    });
    expect(badResetRedirect.status).toBe(403);

    const excludedResetReq = await fx.request("/request-password-reset", {
      body: { email: "bob@example.test" },
    });
    expect(excludedResetReq.status).toBe(200);
    expect(fx.messages).toHaveLength(1);

    const admittedResetReq = await fx.request("/request-password-reset", {
      body: { email: "alice-new@example.test" },
    });
    expect(admittedResetReq.status).toBe(200);
    await vi.waitFor(() => expect(fx.messages).toHaveLength(2));
    const resetMatch = fx.messages[1]!.text.match(
      /https:\/\/apex\.example\.test\/api\/auth\/reset-password\/([^?\s]+)\?[^\s]+/,
    );
    expect(resetMatch).toBeTruthy();
    const resetLink = new URL(resetMatch![0]!);
    const resetToken = resetMatch![1]!;
    expect(resetLink.origin).toBe(CANONICAL_APEX_ORIGIN);
    expect(new URL(resetLink.searchParams.get("callbackURL")!).origin).toBe(CANONICAL_APEX_ORIGIN);

    // Tampered callbackURL on GET /reset-password/:token is rejected
    const tamperedReset = await fx.request(
      `/reset-password/${resetToken}?callbackURL=${encodeURIComponent("https://evil.example.test/pwn")}`,
    );
    expect(tamperedReset.status).toBe(403);

    // Excluded user's reset token cannot be used on canonical apex
    fx.data.verification!.push({
      id: "ver_bob_reset",
      identifier: "reset-password:bob-token",
      value: bob.userId,
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const bobResetAttempt = await fx.request("/reset-password", {
      body: { token: "bob-token", newPassword: "NewPassword456!" },
    });
    expect(bobResetAttempt.status).toBe(403);

    // Admitted user completes password reset and preserves user ID
    const resetComplete = await fx.request("/reset-password", {
      body: { token: resetToken, newPassword: "NewPassword456!" },
    });
    expect(resetComplete.status).toBe(200);
    expect(fx.data.user!.find((u) => u.id === alice.userId)?.id).toBe(alice.userId);
  });

  it("emits and completes password recovery and email change on validated transition origin without leaking apex links or accepting foreign origins", async () => {
    const fx = createFixture({ canonicalRestricted: true, aliasActive: false });
    const bob = await fx.createAccount("bob-other@example.test");
    // Simulate traffic arriving on the validated transition entry (non-Secondfire org)
    fx.setAliasActive(false);
    fx.setTransitionOrigin(TRANSITION_ORIGIN);

    // 1. Foreign redirectTo is rejected on transition origin
    const foreignRedirect = await fx.request("/request-password-reset", {
      body: { email: "bob-other@example.test", redirectTo: "https://evil.example.test/reset" },
      origin: TRANSITION_ORIGIN,
    });
    expect(foreignRedirect.status).toBe(403);
    expect(fx.messages).toHaveLength(0);

    // 2. Recovery on transition origin emits link strictly on transition origin (never apex)
    const resetReq = await fx.request("/request-password-reset", {
      body: {
        email: "bob-other@example.test",
        redirectTo: `${TRANSITION_ORIGIN}/reset-password`,
      },
      origin: TRANSITION_ORIGIN,
    });
    expect(resetReq.status).toBe(200);
    await vi.waitFor(() => expect(fx.messages).toHaveLength(1));
    const resetMatch = fx.messages[0]!.text.match(
      /https:\/\/legacy\.example\.test\/api\/auth\/reset-password\/([^?\s]+)\?[^\s]+/,
    );
    expect(resetMatch).toBeTruthy();
    const resetLink = new URL(resetMatch![0]!);
    const resetToken = resetMatch![1]!;
    expect(resetLink.origin).toBe(TRANSITION_ORIGIN);
    expect(resetLink.searchParams.get("callbackURL")).toBe(`${TRANSITION_ORIGIN}/reset-password`);

    // 3. Tampered foreign callbackURL on GET /reset-password/:token is rejected on transition origin
    const tamperedReset = await fx.request(
      `/reset-password/${resetToken}?callbackURL=${encodeURIComponent("https://evil.example.test/pwn")}`,
      { origin: TRANSITION_ORIGIN },
    );
    expect(tamperedReset.status).toBe(403);

    // 4. Completing GET /reset-password/:token + POST /reset-password succeeds on transition origin (not 403)
    const resetRedirect = await fx.request(`/reset-password/${resetToken}${resetLink.search}`, {
      origin: TRANSITION_ORIGIN,
    });
    expect(resetRedirect.status).toBe(302);
    expect(resetRedirect.headers.get("location")).toBe(
      `${TRANSITION_ORIGIN}/reset-password?token=${resetToken}`,
    );

    const resetDone = await fx.request("/reset-password", {
      body: { token: resetToken, newPassword: "TransitionPassword789!" },
      origin: TRANSITION_ORIGIN,
    });
    expect(resetDone.status).toBe(200);
    expect(fx.data.user!.find((u) => u.id === bob.userId)?.id).toBe(bob.userId);

    // 5. Email change on transition origin also emits and completes strictly on transition origin
    const signInTransition = await fx.request("/sign-in/email", {
      body: { email: "bob-other@example.test", password: "TransitionPassword789!" },
      origin: TRANSITION_ORIGIN,
    });
    expect(signInTransition.status).toBe(200);
    const transitionCookie = fx.cookieFrom(signInTransition);

    const confirmRes = await fx.request("/confirm-identity", {
      body: { password: "TransitionPassword789!" },
      cookie: transitionCookie,
      origin: TRANSITION_ORIGIN,
    });
    expect(confirmRes.status).toBe(200);

    const badEmailChangeCb = await fx.request("/change-email", {
      body: { newEmail: "bob-next@example.test", callbackURL: "https://evil.example.test/steal" },
      cookie: transitionCookie,
      origin: TRANSITION_ORIGIN,
    });
    expect(badEmailChangeCb.status).toBe(403);

    const emailChangeRes = await fx.request("/change-email", {
      body: { newEmail: "bob-next@example.test" },
      cookie: transitionCookie,
      origin: TRANSITION_ORIGIN,
    });
    expect(emailChangeRes.status).toBe(200);
    expect(fx.messages).toHaveLength(2);
    const verifyMatch = fx.messages[1]!.text.match(
      /https:\/\/legacy\.example\.test\/api\/auth\/verify-email[^\s]+/,
    );
    expect(verifyMatch).toBeTruthy();
    const verifyUrl = new URL(verifyMatch![0]!);
    expect(verifyUrl.origin).toBe(TRANSITION_ORIGIN);
    expect(verifyUrl.searchParams.get("callbackURL")).toBe(
      `${TRANSITION_ORIGIN}/app?settings=general`,
    );

    const verifyDone = await fx.request(`/verify-email${verifyUrl.search}`, {
      cookie: transitionCookie,
      origin: TRANSITION_ORIGIN,
    });
    expect(verifyDone.status).toBe(302);
    expect(verifyDone.headers.get("location")).toBe(`${TRANSITION_ORIGIN}/app?settings=general`);
    expect(fx.data.user!.find((u) => u.id === bob.userId)?.email).toBe("bob-next@example.test");
  });
});
