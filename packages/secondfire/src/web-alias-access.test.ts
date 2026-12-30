import { BOT_AVATAR_FILE_PATH, CHAT_QUEUE_PATH } from "@secondfire/contracts";
import { currentDbContext } from "@secondfire/db";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatRequest } from "./chat/http.js";
import { PilotPermissionError } from "./data-levels.js";
import type { WebAliasAccessConfig } from "./web-alias-access.js";
import {
  acceptWebAliasOrganizationInvitation,
  assertWebAliasRpcInputAllowed,
  classifyWebAliasRequest,
  hasWebAliasAdmission,
  isInternalHealthProbe,
  isWebAliasAuthPathAllowed,
  isWebAliasHttpPathAllowed,
  isWebAliasOriginAllowed,
  isWebAliasRequest,
  isWebAliasRpcProcedureAllowed,
  loadWebAliasAccessConfig,
  previewWebAliasOrganizationInvitation,
  resolveWebAliasRequest,
  resolveWebAliasSpaceInviteUrl,
  runWithWebAliasAccess,
  runWithWebAliasTransitionOrigin,
  webAliasAuthCapabilities,
  webAliasCanonicalFullAccess,
  webAliasFullAccessHttpAllowed,
  webAliasInvitationUrl,
  webAliasRestrictedFor,
  webAliasSessionMarkerId,
  webAliasSessionMarkerValue,
  webAliasSpaceInviteUrl,
} from "./web-alias-access.js";
import { mountPilotWorkspace } from "./workspace-routes.js";

const ALIAS_CONFIG: WebAliasAccessConfig = {
  origin: "https://alias.example.test",
  host: "alias.example.test",
  organizationId: "org_alias_test",
  spaceId: "space_alias_test",
  allowedUserIds: new Set(["user_owner_test", "user_invitee_test"]),
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("loadWebAliasAccessConfig", () => {
  it("stays disabled when no KOALA_WEB_ALIAS_* variables are set", () => {
    expect(loadWebAliasAccessConfig({})).toBeNull();
  });

  it("fails closed when partially configured or invalid", () => {
    expect(() =>
      loadWebAliasAccessConfig({ KOALA_WEB_ALIAS_ORIGIN: "https://alias.example.test" }),
    ).toThrow(/must all be set together/);

    expect(() =>
      loadWebAliasAccessConfig({
        KOALA_WEB_ALIAS_ORIGIN: "https://alias.example.test/app",
        KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_alias_test",
        KOALA_WEB_ALIAS_SPACE_ID: "space_alias_test",
        KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_test",
      }),
    ).toThrow(/HTTP\(S\) origin/);
  });

  it("parses valid alias binding with fake fixture values", () => {
    const config = loadWebAliasAccessConfig({
      KOALA_WEB_ALIAS_ORIGIN: "https://ALIAS.EXAMPLE.TEST:443",
      KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_alias_test",
      KOALA_WEB_ALIAS_SPACE_ID: "space_alias_test",
      KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_test, user_invitee_test",
    });
    expect(config).toEqual(ALIAS_CONFIG);
  });

  it("keeps full access empty unless user ids are listed", () => {
    const base = {
      KOALA_WEB_ALIAS_ORIGIN: "https://alias.example.test",
      KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_alias_test",
      KOALA_WEB_ALIAS_SPACE_ID: "space_alias_test",
      KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_test",
    };
    expect(loadWebAliasAccessConfig(base)).not.toHaveProperty("fullAccessUserIds");
    expect(
      loadWebAliasAccessConfig({ ...base, KOALA_WEB_ALIAS_FULL_ACCESS_USER_IDS: " , " }),
    ).not.toHaveProperty("fullAccessUserIds");
    expect(
      loadWebAliasAccessConfig({
        ...base,
        KOALA_WEB_ALIAS_FULL_ACCESS_USER_IDS: "user_owner_test, user_secondfire",
      })?.fullAccessUserIds,
    ).toEqual(new Set(["user_owner_test", "user_secondfire"]));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      loadWebAliasAccessConfig({ KOALA_WEB_ALIAS_FULL_ACCESS_USER_IDS: "user_owner_test" }),
    ).toBeNull();
    expect(error).toHaveBeenCalledOnce();
    const logged = String(error.mock.calls[0]?.[0]);
    expect(logged).toContain("SECONDFIRE_WEB_ALIAS_FULL_ACCESS_USER_IDS");
    expect(logged).toContain("ignored");
    expect(logged).not.toContain("user_owner_test");
    error.mockRestore();
  });
});

describe("isWebAliasRequest and fail-closed origin checks", () => {
  it("matches trusted proxy X-Forwarded-Host, Host, and Origin", () => {
    expect(
      isWebAliasRequest(
        new Headers({ host: "api:3001", "x-forwarded-host": "alias.example.test" }),
        ALIAS_CONFIG,
        { trustedProxy: true },
      ),
    ).toBe(true);

    expect(
      isWebAliasRequest(
        new Headers({
          host: "api:3001",
          "x-forwarded-host": "spoof.example.test, alias.example.test:443",
        }),
        ALIAS_CONFIG,
        { trustedProxy: true },
      ),
    ).toBe(true);

    expect(
      isWebAliasRequest(new Headers({ origin: "https://alias.example.test" }), ALIAS_CONFIG, {
        trustedProxy: false,
      }),
    ).toBe(true);
  });

  it("fails closed on untrusted X-Forwarded-Host without Origin while keeping canonical Origin intact", () => {
    expect(
      isWebAliasRequest(
        new Headers({ host: "api:3001", "x-forwarded-host": "alias.example.test" }),
        ALIAS_CONFIG,
        { trustedProxy: false },
      ),
    ).toBe(true);

    expect(
      isWebAliasRequest(
        new Headers({
          host: "canonical.example.test",
          origin: "https://canonical.example.test",
          "x-forwarded-host": "alias.example.test",
        }),
        ALIAS_CONFIG,
        { trustedProxy: false },
      ),
    ).toBe(false);
  });

  it("refuses mutating alias requests with missing or foreign Origin and cross-site cookie GETs", () => {
    expect(
      isWebAliasOriginAllowed(
        "POST",
        new Headers({ origin: "https://alias.example.test" }),
        ALIAS_CONFIG,
      ),
    ).toBe(true);
    expect(isWebAliasOriginAllowed("POST", new Headers({}), ALIAS_CONFIG)).toBe(false);
    expect(
      isWebAliasOriginAllowed(
        "POST",
        new Headers({ origin: "https://canonical.example.test" }),
        ALIAS_CONFIG,
      ),
    ).toBe(false);
    expect(
      isWebAliasOriginAllowed(
        "GET",
        new Headers({ cookie: "s=1", "sec-fetch-site": "cross-site" }),
        ALIAS_CONFIG,
      ),
    ).toBe(false);
    expect(
      isWebAliasOriginAllowed(
        "GET",
        new Headers({ cookie: "s=1", "sec-fetch-site": "same-origin" }),
        ALIAS_CONFIG,
      ),
    ).toBe(true);
    expect(
      isWebAliasOriginAllowed(
        "GET",
        new Headers({ cookie: "s=1", "sec-fetch-site": "ambiguous" }),
        ALIAS_CONFIG,
      ),
    ).toBe(false);
    expect(
      isWebAliasOriginAllowed(
        "GET",
        new Headers({ "x-forwarded-host": "canonical.example.test, alias.example.test" }),
        ALIAS_CONFIG,
      ),
    ).toBe(false);
    expect(
      isWebAliasOriginAllowed(
        "POST",
        new Headers({
          origin: "https://alias.example.test",
          "sec-fetch-site": "cross-site",
        }),
        ALIAS_CONFIG,
      ),
    ).toBe(false);
  });
});

describe("default-deny HTTP and explicit RPC allowlist on the alias", () => {
  it("allows only password web login, RPC, and verified direct resource paths (excluding async chat queue)", () => {
    expect(isWebAliasHttpPathAllowed("GET", "/api/auth/capabilities")).toBe(true);
    expect(isWebAliasHttpPathAllowed("POST", "/api/auth/sign-in/email")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/auth/get-session")).toBe(true);
    expect(isWebAliasHttpPathAllowed("POST", "/api/auth/sign-out")).toBe(true);
    expect(isWebAliasHttpPathAllowed("POST", "/rpc/bootstrap")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/artifacts/art_1")).toBe(true);
    expect(
      isWebAliasHttpPathAllowed("GET", `${BOT_AVATAR_FILE_PATH}/space_alias_test/bot_1/ver1`),
    ).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/v1/pages/page_1/app.webmanifest")).toBe(true);

    // Confined Pratiche & shell bootstrap endpoints allowed; writes/answers/invites/queue denied
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/workspace")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/chats")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/chats/chat_1")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/chats/chat_1/messages")).toBe(true);
    expect(isWebAliasHttpPathAllowed("POST", "/api/secondfire/chats/chat_1/messages")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/projects")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/teams")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/sources")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/source-versions/ver_1")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/menu")).toBe(true);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/appearance")).toBe(true);

    expect(isWebAliasHttpPathAllowed("POST", "/api/secondfire/chats")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/secondfire/chats/chat_1/answers")).toBe(false);
    expect(isWebAliasHttpPathAllowed("PUT", "/api/secondfire/chats/chat_1/model")).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", "/api/secondfire/chats/chat_1/invites")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/secondfire/chats/chat_1/invites")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/secondfire/projects")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/secondfire/sources")).toBe(false);
    expect(isWebAliasHttpPathAllowed("PUT", "/api/secondfire/appearance")).toBe(false);

    // Async background send queue excluded so revoked actors cannot run later
    expect(isWebAliasHttpPathAllowed("GET", CHAT_QUEUE_PATH)).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", `${CHAT_QUEUE_PATH}/submit`)).toBe(false);

    expect(isWebAliasHttpPathAllowed("GET", "/api/monitoring/config")).toBe(true);
    for (const [method, path] of [
      ["POST", "/api/monitoring/config"],
      ["GET", "/api/monitoring/config/"],
      ["GET", "/api/monitoring/config/other"],
      ["POST", "/api/monitoring/tunnel"],
      ["POST", "/api/monitoring/desktop-sso"],
      ["POST", "/api/monitoring/native/desktop/api/0/envelope/"],
    ] as const) {
      expect(isWebAliasHttpPathAllowed(method, path), `${method} ${path}`).toBe(false);
    }

    // Default-deny for excluded surfaces
    expect(isWebAliasHttpPathAllowed("POST", "/api/auth/sign-up/email")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/auth/sign-in/social")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/auth/passkey/verify-authentication")).toBe(
      false,
    );
    expect(isWebAliasHttpPathAllowed("GET", "/api/shared-pages/share_token")).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", "/api/account/export")).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", "/api/bots/export")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/v1/bots/bot_1/tasks")).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", "/api/v1/page-app")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/webhooks/hook_1")).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/user-devices/pair")).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", "/api/slack/callback")).toBe(false);
    expect(isWebAliasAuthPathAllowed("/sign-in/email")).toBe(true);
    expect(isWebAliasAuthPathAllowed("/sign-up/email")).toBe(false);
  });

  it("restricts pending-invite sessions to invitation preview and accept only", () => {
    expect(
      isWebAliasRpcProcedureAllowed("organizations/invitations/preview", "pending-invite"),
    ).toBe(true);
    expect(
      isWebAliasRpcProcedureAllowed("organizations/invitations/accept", "pending-invite"),
    ).toBe(true);
    expect(isWebAliasRpcProcedureAllowed("bootstrap", "pending-invite")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("spaces/list", "pending-invite")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("me", "pending-invite")).toBe(false);
  });

  it("uses an explicit RPC allowlist with default-deny including exports and unknown procedures", () => {
    expect(isWebAliasRpcProcedureAllowed("bootstrap", "member")).toBe(true);
    expect(isWebAliasRpcProcedureAllowed("spaces/list", "member")).toBe(true);
    expect(isWebAliasRpcProcedureAllowed("threads/send", "member")).toBe(true);
    expect(isWebAliasRpcProcedureAllowed("notifications/subscribe", "member")).toBe(true);
    expect(isWebAliasRpcProcedureAllowed("spaceSettings/browser", "member")).toBe(true);
    expect(isWebAliasRpcProcedureAllowed("spaceSettings/setBrowser", "member")).toBe(true);
    expect(isWebAliasRpcProcedureAllowed("spaceSettings/setOverride", "member")).toBe(true);

    // Denied by default
    expect(isWebAliasRpcProcedureAllowed("export/bot", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("export/accountPage", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("export/accountToken", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("threads/export", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("pages/setVisibility", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("spaces/create", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("spaces/remove", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("organizations/create", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("organizations/remove", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("apiKeys/create", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("messaging/list", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("devices/list", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("unknown/futureProcedure", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("computer/status", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("computer/screenUrl", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("agentSkills/list", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("messaging/status", "member")).toBe(false);
    expect(isWebAliasRpcProcedureAllowed("connections/list", "member")).toBe(false);

    const opened = [
      "agentSkills/list",
      "messaging/status",
      "messaging/installations/list",
      "voice/status",
      "connections/list",
      "connections/catalog",
      "trustedLinkSites/list",
      "export/accountPage",
      "export/accountToken",
      "computer/status",
      "computer/screenUrl",
      "spaces/create",
    ];
    for (const procedure of opened) {
      expect(isWebAliasRpcProcedureAllowed(procedure, "member", true), procedure).toBe(true);
      expect(isWebAliasRpcProcedureAllowed(procedure, "pending-invite", true), procedure).toBe(
        false,
      );
    }

    expect(() =>
      assertWebAliasRpcInputAllowed({ spaceId: "space_alias_test" }, ALIAS_CONFIG),
    ).not.toThrow();
    expect(() =>
      assertWebAliasRpcInputAllowed({ spaceId: "space_other_test" }, ALIAS_CONFIG),
    ).toThrow(/not available/);
    expect(() =>
      assertWebAliasRpcInputAllowed({ organizationId: "org_other_test" }, ALIAS_CONFIG),
    ).toThrow(/not available/);
    expect(() =>
      assertWebAliasRpcInputAllowed(
        { nested: { spaceIds: ["space_alias_test", "space_other_test"] } },
        ALIAS_CONFIG,
      ),
    ).toThrow(/not available/);

    const canonical = { ...ALIAS_CONFIG, isCanonicalOrigin: true as const };
    const activeOther = { spaceId: "space_other_test", organizationId: "org_other_test" };
    expect(() => assertWebAliasRpcInputAllowed({ spaceId: "space_other_test" }, canonical)).toThrow(
      /not available/,
    );
    expect(() =>
      assertWebAliasRpcInputAllowed({ spaceId: "space_other_test" }, canonical, activeOther),
    ).not.toThrow();
    expect(() =>
      assertWebAliasRpcInputAllowed({ organizationId: "org_other_test" }, canonical, activeOther),
    ).not.toThrow();
    expect(() =>
      assertWebAliasRpcInputAllowed({ organizationId: "org_alias_test" }, canonical, activeOther),
    ).toThrow(/not available/);
    expect(() =>
      assertWebAliasRpcInputAllowed({ spaceId: "space_third_test" }, canonical, activeOther),
    ).toThrow(/not available/);
    const listed = { ...canonical, fullAccessUserIds: new Set(["user_owner_test"]) };
    expect(() =>
      assertWebAliasRpcInputAllowed({ spaceId: "space_third_test" }, listed, activeOther),
    ).toThrow(/not available/);
  });

  it("grants canonical full access only to a listed account", () => {
    const canonical = {
      ...ALIAS_CONFIG,
      isCanonicalOrigin: true as const,
      fullAccessUserIds: new Set(["user_owner_test"]),
    };
    const empty = { ...ALIAS_CONFIG, isCanonicalOrigin: true as const };
    const secondary = { ...ALIAS_CONFIG, fullAccessUserIds: new Set(["user_owner_test"]) };
    expect(webAliasCanonicalFullAccess(canonical, "user_owner_test")).toBe(true);
    expect(webAliasCanonicalFullAccess(canonical, "user_secondfire")).toBe(false);
    expect(webAliasCanonicalFullAccess(empty, "user_owner_test")).toBe(false);
    expect(webAliasCanonicalFullAccess(secondary, "user_owner_test")).toBe(false);
    expect(webAliasRestrictedFor(canonical, "user_owner_test")).toBe(false);
    expect(webAliasRestrictedFor(canonical, "user_secondfire")).toBe(true);
    expect(webAliasRestrictedFor(empty, "user_owner_test")).toBe(true);
    expect(webAliasRestrictedFor(secondary, "user_owner_test")).toBe(true);
    expect(webAliasRestrictedFor(null, "user_owner_test")).toBe(false);
    expect(
      webAliasFullAccessHttpAllowed(canonical, "GET", "/api/account/export", "user_owner_test"),
    ).toBe(true);
    expect(
      webAliasFullAccessHttpAllowed(canonical, "POST", "/api/account/import", "user_owner_test"),
    ).toBe(true);
    expect(
      webAliasFullAccessHttpAllowed(
        canonical,
        "POST",
        "/api/secondfire/sources",
        "user_owner_test",
      ),
    ).toBe(true);
    expect(
      webAliasFullAccessHttpAllowed(canonical, "GET", "/api/v1/models", "user_owner_test"),
    ).toBe(true);
    expect(
      webAliasFullAccessHttpAllowed(canonical, "GET", "/api/v1/models", "user_secondfire"),
    ).toBe(false);
    expect(
      webAliasFullAccessHttpAllowed(secondary, "GET", "/api/v1/models", "user_owner_test"),
    ).toBe(false);
    expect(
      webAliasFullAccessHttpAllowed(empty, "GET", "/api/account/export", "user_owner_test"),
    ).toBe(false);
    expect(
      webAliasFullAccessHttpAllowed(secondary, "GET", "/api/account/export", "user_owner_test"),
    ).toBe(false);
    expect(
      webAliasFullAccessHttpAllowed(
        canonical,
        "POST",
        "/api/auth/sign-up/email",
        "user_owner_test",
      ),
    ).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", "/api/account/export", canonical)).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", CHAT_QUEUE_PATH, canonical)).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/voice/speak", canonical)).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/voice/transcribe", canonical)).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/devices/pair", canonical)).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", "/api/bots/export", canonical)).toBe(false);
    expect(isWebAliasHttpPathAllowed("GET", "/api/audit-events/export", canonical)).toBe(false);
    expect(isWebAliasHttpPathAllowed("POST", "/api/auth/phone-pairing/exchange", canonical)).toBe(
      true,
    );
    expect(isWebAliasHttpPathAllowed("POST", "/api/auth/phone-pairing/exchange", secondary)).toBe(
      false,
    );
    expect(isWebAliasHttpPathAllowed("POST", "/api/auth/phone-pairing/create", canonical)).toBe(
      false,
    );
    expect(isWebAliasAuthPathAllowed("/phone-pairing/exchange", canonical)).toBe(true);
    expect(isWebAliasAuthPathAllowed("/phone-pairing/exchange", secondary)).toBe(false);
    expect(isWebAliasAuthPathAllowed("/phone-pairing/create", canonical)).toBe(false);
    expect(isWebAliasAuthPathAllowed("/phone-pairing/create", canonical, "user_owner_test")).toBe(
      true,
    );
    expect(isWebAliasAuthPathAllowed("/phone-pairing/create", canonical, "user_secondfire")).toBe(
      false,
    );
    expect(isWebAliasAuthPathAllowed("/phone-pairing/create", secondary, "user_owner_test")).toBe(
      false,
    );
    expect(
      isWebAliasAuthPathAllowed("/account-switching/switch", canonical, "user_owner_test"),
    ).toBe(true);
    expect(
      isWebAliasAuthPathAllowed("/account-switching/switch", canonical, "user_secondfire"),
    ).toBe(false);
    expect(isWebAliasAuthPathAllowed("/sign-up/email", canonical, "user_owner_test")).toBe(false);
    expect(isWebAliasAuthPathAllowed("/delete-user", canonical, "user_owner_test")).toBe(false);
    for (const [method, path] of [
      ["POST", "/api/voice/speak"],
      ["POST", "/api/voice/transcribe"],
      ["POST", "/api/devices/pair"],
      ["GET", "/api/devices"],
      ["GET", "/api/bots/export"],
      ["POST", "/api/bots/export"],
      ["GET", "/api/audit-events/export"],
      ["GET", "/api/v1/pages/shared/tok_1"],
      ["POST", "/api/auth/phone-pairing/create"],
      ["GET", "/api/auth/phone-pairing/list"],
      ["POST", "/api/auth/account-switching/switch"],
    ] as const) {
      expect(webAliasFullAccessHttpAllowed(canonical, method, path, "user_owner_test")).toBe(true);
      expect(webAliasFullAccessHttpAllowed(canonical, method, path, "user_secondfire")).toBe(false);
      expect(webAliasFullAccessHttpAllowed(secondary, method, path, "user_owner_test")).toBe(false);
    }
    expect(
      webAliasFullAccessHttpAllowed(
        canonical,
        "POST",
        "/api/auth/sign-up/email",
        "user_owner_test",
      ),
    ).toBe(false);
    expect(
      webAliasFullAccessHttpAllowed(canonical, "POST", "/api/auth/delete-user", "user_owner_test"),
    ).toBe(false);
    expect(
      webAliasFullAccessHttpAllowed(
        canonical,
        "POST",
        "/api/auth/first-account",
        "user_owner_test",
      ),
    ).toBe(false);
  });

  it("omits the workspace restriction only for a canonical full-access account", async () => {
    let userId = "user_owner_test";
    const app = new Hono();
    mountPilotWorkspace(app, {
      prisma: {
        $queryRaw: async () => [{ manage: false, member: false }],
        bot: { findMany: async () => [] },
      } as never,
      origin: "https://apex.example.test",
      sessionActor: async () => ({ userId, spaceId: "space_alias_test" }),
      sessionUser: async () => ({ id: userId, name: "Ada" }),
    });
    const read = (config: WebAliasAccessConfig) =>
      runWithWebAliasAccess(config, () =>
        app.request("https://apex.example.test/api/secondfire/workspace", {
          headers: { origin: config.origin, cookie: "session=1" },
        }),
      );
    const canonical = {
      ...ALIAS_CONFIG,
      origin: "https://apex.example.test",
      host: "apex.example.test",
      allowedUserIds: new Set(["user_owner_test", "user_secondfire"]),
      isCanonicalOrigin: true as const,
      fullAccessUserIds: new Set(["user_owner_test"]),
    };
    const opened = await read(canonical);
    expect(opened.status).toBe(200);
    expect(await opened.json()).not.toHaveProperty("restrictedWebAlias");

    userId = "user_secondfire";
    const secondfire = await read(canonical);
    expect(secondfire.status).toBe(200);
    expect((await secondfire.json()).restrictedWebAlias).toBe(true);

    userId = "user_owner_test";
    const empty: WebAliasAccessConfig = { ...canonical };
    delete empty.fullAccessUserIds;
    const closed = await read(empty);
    expect((await closed.json()).restrictedWebAlias).toBe(true);

    const secondary = await read({
      ...ALIAS_CONFIG,
      allowedUserIds: new Set(["user_owner_test", "user_secondfire"]),
      fullAccessUserIds: new Set(["user_owner_test"]),
    });
    expect(secondary.status).toBe(200);
    expect((await secondary.json()).restrictedWebAlias).toBe(true);
  });

  it("strips non-password auth capabilities with contract-valid nativePasskeys and routes reserved invitation URLs", () => {
    const restricted = webAliasAuthCapabilities({
      sso: { name: "Corp", availability: "available" },
      providers: [
        { id: "google", name: "Google" },
        { id: "apple", name: "Apple" },
      ],
      passwordAuth: true,
      passwordReset: true,
      resetUrl: "https://canonical.example.test/reset-password",
      emailCode: true,
      registrationOpen: true,
      firstAccountSetup: true,
      billing: false,
      passkeyRpId: "canonical.example.test",
      nativePasskeys: { ios: true, android: true },
      passkeySignInUrl: "https://canonical.example.test/passkey",
      crispWebsiteId: null,
      demoAccount: { email: "demo@example.test", password: "demo" },
    });
    expect(restricted).toMatchObject({
      sso: null,
      providers: [],
      passwordAuth: true,
      passwordReset: false,
      resetUrl: null,
      emailCode: false,
      registrationOpen: false,
      passkeyRpId: null,
      nativePasskeys: { ios: false, android: false },
      passkeySignInUrl: null,
      demoAccount: null,
    });

    expect(
      webAliasInvitationUrl(
        "org_alias_test",
        "inv_1",
        "https://canonical.example.test",
        ALIAS_CONFIG,
      ),
    ).toBe("https://alias.example.test/join/inv_1");
    expect(
      webAliasInvitationUrl(
        "org_other_test",
        "inv_2",
        "https://canonical.example.test",
        ALIAS_CONFIG,
      ),
    ).toBe("https://canonical.example.test/join/inv_2");
    expect(
      webAliasInvitationUrl("org_alias_test", "inv_3", "https://canonical.example.test", null),
    ).toBe("https://canonical.example.test/join/inv_3");

    expect(webAliasSessionMarkerId("sess_1")).toBe("web-alias-session:sess_1");
    expect(webAliasSessionMarkerValue(ALIAS_CONFIG, "user_owner_test")).toBe(
      "alias.example.test:org_alias_test:space_alias_test:user_owner_test",
    );
  });
});

describe("alias admission and invitation lifecycle fixtures", () => {
  function createInvitationFixture(options: {
    now: Date;
    status?: string;
    expiresAt?: Date;
    organizationId?: string;
    recipientEmail?: string;
    userEmail?: string;
    userVerified?: boolean;
    alreadyInDesignatedSpace?: boolean;
    spaceActive?: boolean;
  }) {
    let status = options.status ?? "pending";
    let inDesignatedSpace = options.alreadyInDesignatedSpace ?? false;
    const spaceActive = options.spaceActive ?? true;
    const expiresAt = options.expiresAt ?? new Date(options.now.getTime() + 7 * 24 * 60 * 60_000);
    const organizationId = options.organizationId ?? ALIAS_CONFIG.organizationId;
    const recipientEmail = options.recipientEmail ?? "invitee@example.test";
    const createdMembers: Array<{
      id: string;
      organizationId: string;
      userId: string;
      role: string;
    }> = [];
    const createdSpaceMembers: Array<{
      id: string;
      organizationId: string;
      spaceId: string;
      userId: string;
      role: string;
    }> = [];
    const deletedDefaultSpaces: string[] = [];

    const db = {
      invitation: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          const gt = (where.expiresAt as { gt?: Date } | undefined)?.gt;
          if (where.id && where.id !== "inv_1") return null;
          if (where.organizationId && where.organizationId !== organizationId) return null;
          if (where.email && where.email !== recipientEmail) return null;
          if (where.status && where.status !== status) return null;
          if (gt && !(expiresAt > gt)) return null;
          return {
            id: "inv_1",
            organizationId,
            email: recipientEmail,
            role: "member",
            organization: { name: "Alias Org" },
            user: { name: "Owner Example" },
          };
        }),
        updateMany: vi.fn(
          async ({ where, data }: { where: Record<string, unknown>; data: { status: string } }) => {
            const gt = (where.expiresAt as { gt?: Date } | undefined)?.gt;
            if (
              where.id === "inv_1" &&
              where.organizationId === organizationId &&
              where.status === status &&
              (!gt || expiresAt > gt)
            ) {
              status = data.status;
              return { count: 1 };
            }
            return { count: 0 };
          },
        ),
      },
      user: {
        findUnique: vi.fn(async () => ({
          email: options.userEmail ?? "invitee@example.test",
          emailVerified: options.userVerified ?? true,
        })),
      },
      space: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          if (
            spaceActive &&
            where.id === ALIAS_CONFIG.spaceId &&
            where.organizationId === ALIAS_CONFIG.organizationId
          ) {
            return { id: ALIAS_CONFIG.spaceId };
          }
          return null;
        }),
      },
      member: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(
          async ({
            data,
          }: {
            data: { id: string; organizationId: string; userId: string; role: string };
          }) => {
            createdMembers.push(data);
            return data;
          },
        ),
        update: vi.fn(async () => null),
      },
      spaceMember: {
        findFirst: vi.fn(async () =>
          inDesignatedSpace ? { id: "sm_1", spaceId: ALIAS_CONFIG.spaceId } : null,
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              id: string;
              organizationId: string;
              spaceId: string;
              userId: string;
              role: string;
            };
          }) => {
            inDesignatedSpace = true;
            createdSpaceMembers.push(data);
            return data;
          },
        ),
        deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
          deletedDefaultSpaces.push(where.id);
          return { count: 1 };
        }),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
      $queryRaw: vi.fn(async () => [{ visible: true }]),
    };
    return {
      db,
      createdMembers,
      createdSpaceMembers,
      deletedDefaultSpaces,
      revokeSpace: () => {
        inDesignatedSpace = false;
      },
      getStatus: () => status,
    };
  }

  it("assigns member role in designated Space in the same transaction, rejects revoked Space member, and enforces single-use", async () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const fixture = createInvitationFixture({ now });

    // Third user is never admitted
    await expect(
      hasWebAliasAdmission(
        fixture.db as never,
        { id: "user_third_test", email: "third@example.test", emailVerified: true },
        ALIAS_CONFIG,
        { now: () => now },
      ),
    ).resolves.toBe(false);

    // Allowed invitee with pending invite is admitted without creating a personal Space
    await expect(
      hasWebAliasAdmission(
        fixture.db as never,
        { id: "user_invitee_test", email: "invitee@example.test", emailVerified: true },
        ALIAS_CONFIG,
        { now: () => now },
      ),
    ).resolves.toBe(true);

    // Preview succeeds
    await expect(
      previewWebAliasOrganizationInvitation(fixture.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
      }),
    ).resolves.toEqual({ organizationName: "Alias Org", inviterName: "Owner Example" });

    // Accept consumes invitation, adds org member + member role on designated Space alone
    const accepted = await acceptWebAliasOrganizationInvitation(fixture.db as never, {
      invitationId: "inv_1",
      userId: "user_invitee_test",
      config: ALIAS_CONFIG,
      now: () => now,
      canEnterSpace: async () => true,
    });
    expect(accepted).toEqual({
      organizationId: "org_alias_test",
      spaceId: "space_alias_test",
      awaitingSpaceAccess: false,
      enrolledSpaceIds: ["space_alias_test"],
      spaceMemberCreated: true,
    });
    expect(fixture.createdMembers).toHaveLength(1);
    expect(fixture.createdSpaceMembers).toEqual([
      expect.objectContaining({
        organizationId: "org_alias_test",
        spaceId: "space_alias_test",
        userId: "user_invitee_test",
        role: "member",
      }),
    ]);
    expect(fixture.deletedDefaultSpaces).toEqual([
      `default-space-member:${fixture.createdMembers[0]!.id}`,
    ]);

    // After Space revocation, org membership alone does NOT admit session/get-session
    fixture.revokeSpace();
    await expect(
      hasWebAliasAdmission(
        fixture.db as never,
        { id: "user_invitee_test", email: "invitee@example.test", emailVerified: true },
        ALIAS_CONFIG,
        { now: () => now },
      ),
    ).resolves.toBe(false);

    // Consumed invitation cannot be reused
    await expect(
      acceptWebAliasOrganizationInvitation(fixture.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
        canEnterSpace: async () => true,
      }),
    ).rejects.toThrow();
  });

  it("preserves existing Space role and refuses inactive/paused designated Space", async () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const existing = createInvitationFixture({ now, alreadyInDesignatedSpace: true });

    const accepted = await acceptWebAliasOrganizationInvitation(existing.db as never, {
      invitationId: "inv_1",
      userId: "user_invitee_test",
      config: ALIAS_CONFIG,
      now: () => now,
      canEnterSpace: async () => true,
    });
    expect(accepted).toEqual({
      organizationId: "org_alias_test",
      spaceId: "space_alias_test",
      awaitingSpaceAccess: false,
      enrolledSpaceIds: ["space_alias_test"],
      spaceMemberCreated: false,
    });
    expect(existing.createdSpaceMembers).toHaveLength(0);

    const inactive = createInvitationFixture({ now, spaceActive: false });
    await expect(
      acceptWebAliasOrganizationInvitation(inactive.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
      }),
    ).rejects.toThrow();

    // Concurrent invitation acceptance: exactly one succeeds, the other fails atomically
    const concurrent = createInvitationFixture({ now });
    const [first, second] = await Promise.allSettled([
      acceptWebAliasOrganizationInvitation(concurrent.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
        canEnterSpace: async () => true,
      }),
      acceptWebAliasOrganizationInvitation(concurrent.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
        canEnterSpace: async () => true,
      }),
    ]);
    expect([first.status, second.status].sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("rejects wrong recipient, unverified email, wrong org, cancelled, and expired invitations", async () => {
    const now = new Date("2026-12-17T12:00:00Z");

    const wrongRecipient = createInvitationFixture({
      now,
      recipientEmail: "other@example.test",
      userEmail: "invitee@example.test",
    });
    await expect(
      acceptWebAliasOrganizationInvitation(wrongRecipient.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
      }),
    ).rejects.toThrow();

    const unverified = createInvitationFixture({ now, userVerified: false });
    await expect(
      acceptWebAliasOrganizationInvitation(unverified.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
      }),
    ).rejects.toThrow();

    const wrongOrg = createInvitationFixture({ now, organizationId: "org_other_test" });
    await expect(
      acceptWebAliasOrganizationInvitation(wrongOrg.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
      }),
    ).rejects.toThrow();

    const cancelled = createInvitationFixture({ now, status: "canceled" });
    await expect(
      acceptWebAliasOrganizationInvitation(cancelled.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => now,
      }),
    ).rejects.toThrow();

    const afterExpiry = new Date(now.getTime() + 7 * 24 * 60 * 60_000 + 1000);
    const expired = createInvitationFixture({ now });
    await expect(
      acceptWebAliasOrganizationInvitation(expired.db as never, {
        invitationId: "inv_1",
        userId: "user_invitee_test",
        config: ALIAS_CONFIG,
        now: () => afterExpiry,
      }),
    ).rejects.toThrow();
  });
});

describe("chatRequest confinement on the restricted web alias", () => {
  const ROOM_IN_ALIAS = "11111111-1111-4111-8111-111111111111";
  const ROOM_IN_OTHER = "22222222-2222-4222-8222-222222222222";

  it("always resolves from sessionActor, verifies the alias origin and Space, then checks the room as the bound tenant", async () => {
    const handlerReached = vi.fn();
    const sessionActor = vi.fn(async () => ({
      userId: "user_owner_test",
      spaceId: "space_alias_test",
    }));
    const prisma = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join("?");
        if (sql.includes("secondfire_pilot_chats")) {
          expect(currentDbContext()).toEqual({
            kind: "tenant",
            userId: "user_owner_test",
            spaceId: "space_alias_test",
          });
          const [chatId, spaceId] = values;
          return chatId === ROOM_IN_ALIAS && spaceId === "space_alias_test"
            ? [{ id: ROOM_IN_ALIAS }]
            : [];
        }
        return [];
      }),
    };
    const app = new Hono();
    const participant = chatRequest(
      {
        prisma: prisma as never,
        origin: "https://canonical.example.test",
        sessionUser: async () => ({ id: "user_owner_test", name: "Owner" }),
        sessionActor,
      },
      true,
    );
    app.post(
      "/api/secondfire/chats/:chat/messages",
      participant(async (c, actor) => {
        handlerReached(actor);
        return c.json({ ok: true, spaceId: actor.spaceId });
      }),
    );

    // Foreign x-rakazo-space-id header -> 403 before sessionActor or handler
    const foreignSpaceRes = await runWithWebAliasAccess(ALIAS_CONFIG, () =>
      app.request(`/api/secondfire/chats/${ROOM_IN_ALIAS}/messages`, {
        method: "POST",
        headers: {
          origin: "https://alias.example.test",
          cookie: "s=1",
          "x-rakazo-space-id": "space_other_test",
        },
      }),
    );
    expect(foreignSpaceRes.status).toBe(403);
    expect(handlerReached).not.toHaveBeenCalled();

    // Foreign origin (canonical) on alias -> 403
    const foreignOriginRes = await runWithWebAliasAccess(ALIAS_CONFIG, () =>
      app.request(`/api/secondfire/chats/${ROOM_IN_ALIAS}/messages`, {
        method: "POST",
        headers: {
          origin: "https://canonical.example.test",
          cookie: "s=1",
          "x-rakazo-space-id": "space_alias_test",
        },
      }),
    );
    expect(foreignOriginRes.status).toBe(403);
    expect(handlerReached).not.toHaveBeenCalled();

    // Room belonging to another Space -> 404 before the handler
    const foreignRoomRes = await runWithWebAliasAccess(ALIAS_CONFIG, () =>
      app.request(`/api/secondfire/chats/${ROOM_IN_OTHER}/messages`, {
        method: "POST",
        headers: {
          origin: "https://alias.example.test",
          cookie: "s=1",
          "x-rakazo-space-id": "space_alias_test",
        },
      }),
    );
    expect(foreignRoomRes.status).toBe(404);
    expect(sessionActor).toHaveBeenCalledTimes(1);
    expect(handlerReached).not.toHaveBeenCalled();

    // Valid alias room + alias origin + bound sessionActor -> 200
    const okRes = await runWithWebAliasAccess(ALIAS_CONFIG, () =>
      app.request(`/api/secondfire/chats/${ROOM_IN_ALIAS}/messages`, {
        method: "POST",
        headers: {
          origin: "https://alias.example.test",
          cookie: "s=1",
          "x-rakazo-space-id": "space_alias_test",
        },
      }),
    );
    expect(okRes.status).toBe(200);
    await expect(okRes.json()).resolves.toEqual({ ok: true, spaceId: "space_alias_test" });
    expect(sessionActor).toHaveBeenCalledTimes(2);
    expect(handlerReached).toHaveBeenCalledOnce();
  });

  it("on the canonical apex follows each resolved membership and keeps a Secondfire-only account out of the other Space", async () => {
    const canonical: WebAliasAccessConfig = {
      ...ALIAS_CONFIG,
      origin: "https://apex.example.test",
      host: "apex.example.test",
      isCanonicalOrigin: true,
      allowedUserIds: new Set(["user_both", "user_secondfire"]),
    };
    const actors = new Map([
      ["user_both", { userId: "user_both", spaceId: "space_other_test" }],
      ["user_secondfire", { userId: "user_secondfire", spaceId: "space_alias_test" }],
    ]);
    const prisma = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join("?");
        if (!sql.includes("secondfire_pilot_chats")) return [];
        const [chatId, spaceId] = values;
        const rooms: Record<string, string> = {
          [ROOM_IN_ALIAS]: "space_alias_test",
          [ROOM_IN_OTHER]: "space_other_test",
        };
        return rooms[String(chatId)] === spaceId ? [{ id: chatId }] : [];
      }),
    };
    const app = new Hono();
    app.post(
      "/api/secondfire/chats/:chat/messages",
      chatRequest(
        {
          prisma: prisma as never,
          origin: "https://apex.example.test",
          sessionUser: async (request) => {
            const userId = new URL(request.url).searchParams.get("user");
            return userId ? { id: userId, name: "Member" } : null;
          },
          sessionActor: async (request) =>
            actors.get(new URL(request.url).searchParams.get("user") ?? "") ?? null,
        },
        true,
      )(async (c, actor) => c.json({ ok: true, spaceId: actor.spaceId })),
    );
    const post = (user: string, spaceId: string, room: string) =>
      runWithWebAliasAccess(canonical, () =>
        app.request(`/api/secondfire/chats/${room}/messages?user=${user}`, {
          method: "POST",
          headers: {
            origin: "https://apex.example.test",
            cookie: "s=1",
            "x-rakazo-space-id": spaceId,
          },
        }),
      );

    const both = await post("user_both", "space_other_test", ROOM_IN_OTHER);
    expect(both.status).toBe(200);
    await expect(both.json()).resolves.toEqual({ ok: true, spaceId: "space_other_test" });

    const deniedHeader = await post("user_secondfire", "space_other_test", ROOM_IN_OTHER);
    expect(deniedHeader.status).toBe(401);

    const otherRoom = await post("user_secondfire", "space_alias_test", ROOM_IN_OTHER);
    expect(otherRoom.status).toBe(404);

    const ownRoom = await post("user_secondfire", "space_alias_test", ROOM_IN_ALIAS);
    expect(ownRoom.status).toBe(200);
    await expect(ownRoom.json()).resolves.toEqual({ ok: true, spaceId: "space_alias_test" });
  });

  it("enforces fail-closed origin classification, explicit transition origins, and verified internal probes when canonical", async () => {
    const canonicalConfig = loadWebAliasAccessConfig(
      {
        WEB_ORIGIN: "https://apex.example.test",
        KOALA_WEB_ALIAS_ORIGIN: "https://apex.example.test",
        KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_sf_fake",
        KOALA_WEB_ALIAS_SPACE_ID: "space_sf_fake",
        KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_fake,user_invitee_fake",
        KOALA_WEB_ALIAS_TRANSITION_ORIGINS: "https://legacy.example.test",
      },
      "https://apex.example.test",
    );
    expect(canonicalConfig).not.toBeNull();
    expect(canonicalConfig!.isCanonicalOrigin).toBe(true);
    expect(canonicalConfig!.transitionOrigins).toEqual(new Set(["https://legacy.example.test"]));
    expect(canonicalConfig!.transitionHosts).toEqual(new Set(["legacy.example.test"]));

    const canonicalWithoutTransition = loadWebAliasAccessConfig(
      {
        WEB_ORIGIN: "https://apex.example.test",
        KOALA_WEB_ALIAS_ORIGIN: "https://apex.example.test",
        KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_sf_fake",
        KOALA_WEB_ALIAS_SPACE_ID: "space_sf_fake",
        KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_fake,user_invitee_fake",
      },
      "https://apex.example.test",
    );
    expect(canonicalWithoutTransition!.transitionOrigins).toBeUndefined();

    // Invalid transition origin configurations fail closed
    expect(() =>
      loadWebAliasAccessConfig({
        KOALA_WEB_ALIAS_ORIGIN: "https://apex.example.test",
        KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_sf_fake",
        KOALA_WEB_ALIAS_SPACE_ID: "space_sf_fake",
        KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_fake",
        KOALA_WEB_ALIAS_TRANSITION_ORIGINS: "https://apex.example.test",
      }),
    ).toThrow(/must not include SECONDFIRE_WEB_ALIAS_ORIGIN/);
    expect(() =>
      loadWebAliasAccessConfig({
        KOALA_WEB_ALIAS_ORIGIN: "https://apex.example.test",
        KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_sf_fake",
        KOALA_WEB_ALIAS_SPACE_ID: "space_sf_fake",
        KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_fake",
        KOALA_WEB_ALIAS_TRANSITION_ORIGINS: "https://legacy.example.test/path",
      }),
    ).toThrow(/SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS/);
    expect(() =>
      loadWebAliasAccessConfig({
        KOALA_WEB_ALIAS_TRANSITION_ORIGINS: "https://legacy.example.test",
      }),
    ).toThrow(/must all be set together/);

    const aliasOnlyConfig = loadWebAliasAccessConfig(
      {
        WEB_ORIGIN: "https://legacy.example.test",
        KOALA_WEB_ALIAS_ORIGIN: "https://apex.example.test",
        KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_sf_fake",
        KOALA_WEB_ALIAS_SPACE_ID: "space_sf_fake",
        KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_fake,user_invitee_fake",
      },
      "https://legacy.example.test",
    );
    expect(aliasOnlyConfig!.isCanonicalOrigin).toBeUndefined();

    // Legitimate canonical flows -> "restricted"
    expect(
      classifyWebAliasRequest(
        "POST",
        "/rpc/bootstrap",
        {
          host: "api:3001",
          "x-forwarded-host": "apex.example.test",
          origin: "https://apex.example.test",
        },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("restricted");
    expect(
      classifyWebAliasRequest(
        "GET",
        "/api/auth/capabilities",
        { host: "apex.example.test" },
        canonicalConfig,
        { trustedProxy: false, peer: "198.51.100.9" },
      ),
    ).toBe("restricted");

    // Legitimate explicit transition flows via trusted proxy -> "transition"
    expect(
      classifyWebAliasRequest(
        "POST",
        "/rpc/bootstrap",
        {
          host: "api:3001",
          "x-forwarded-host": "legacy.example.test",
          origin: "https://legacy.example.test",
        },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("transition");
    expect(
      classifyWebAliasRequest(
        "GET",
        "/api/auth/get-session",
        { host: "legacy.example.test" },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("transition");

    // Without explicit KOALA_WEB_ALIAS_TRANSITION_ORIGINS, legacy.example.test is denied
    expect(
      classifyWebAliasRequest(
        "POST",
        "/rpc/bootstrap",
        {
          host: "api:3001",
          "x-forwarded-host": "legacy.example.test",
          origin: "https://legacy.example.test",
        },
        canonicalWithoutTransition,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("deny");

    // Synthetic invalid, unknown, ambiguous, or untrusted inputs -> "deny"
    const deniedCases: Array<{
      label: string;
      method?: string;
      pathname?: string;
      headers: Record<string, string>;
      trustedProxy: boolean;
      peer?: string;
    }> = [
      {
        label: "unknown multi-label host (shape never frees a host)",
        headers: { host: "unknown.example.test" },
        trustedProxy: true,
      },
      {
        label: "unknown X-Forwarded-Host even from trusted proxy",
        headers: { host: "api:3001", "x-forwarded-host": "unknown.example.test" },
        trustedProxy: true,
      },
      {
        label: "internal host without forwarding on non-probe route",
        headers: { host: "api:3001" },
        trustedProxy: true,
      },
      {
        label: "missing Host and forwarding headers",
        headers: {},
        trustedProxy: true,
      },
      {
        label: "untrusted peer claiming transition host via X-Forwarded-Host",
        headers: { host: "api:3001", "x-forwarded-host": "legacy.example.test" },
        trustedProxy: false,
      },
      {
        label: "untrusted peer claiming transition host directly via Host",
        headers: { host: "legacy.example.test" },
        trustedProxy: false,
      },
      {
        label: "untrusted peer sending Forwarded header",
        headers: { host: "api:3001", forwarded: "host=legacy.example.test" },
        trustedProxy: false,
      },
      {
        label: "ambiguous multi-host X-Forwarded-Host",
        headers: { host: "api:3001", "x-forwarded-host": "legacy.example.test, apex.example.test" },
        trustedProxy: true,
      },
      {
        label: "malformed X-Forwarded-Host",
        headers: { host: "api:3001", "x-forwarded-host": "bad host/path" },
        trustedProxy: true,
      },
      {
        label: "empty X-Forwarded-Host",
        headers: { host: "api:3001", "x-forwarded-host": "   " },
        trustedProxy: true,
      },
      {
        label: "malformed Host header",
        headers: { host: "apex.example.test/evil" },
        trustedProxy: true,
      },
      {
        label: "trailing-dot Host header",
        headers: { host: "apex.example.test." },
        trustedProxy: true,
      },
      {
        label: "opaque Origin: null",
        headers: { host: "api:3001", "x-forwarded-host": "apex.example.test", origin: "null" },
        trustedProxy: true,
      },
      {
        label: "Origin with path",
        headers: {
          host: "api:3001",
          "x-forwarded-host": "apex.example.test",
          origin: "https://apex.example.test/app",
        },
        trustedProxy: true,
      },
      {
        label: "conflicting X-Forwarded-Host (apex) and Origin (transition)",
        headers: {
          host: "api:3001",
          "x-forwarded-host": "apex.example.test",
          origin: "https://legacy.example.test",
        },
        trustedProxy: true,
      },
      {
        label: "conflicting X-Forwarded-Host (transition) and Origin (apex)",
        headers: {
          host: "api:3001",
          "x-forwarded-host": "legacy.example.test",
          origin: "https://apex.example.test",
        },
        trustedProxy: true,
      },
      {
        label: "conflicting X-Forwarded-Host and Forwarded host",
        headers: {
          host: "api:3001",
          "x-forwarded-host": "apex.example.test",
          forwarded: "host=legacy.example.test",
        },
        trustedProxy: true,
      },
      {
        label: "malformed Forwarded header",
        headers: {
          host: "api:3001",
          "x-forwarded-host": "apex.example.test",
          forwarded: 'host="unclosed',
        },
        trustedProxy: true,
      },
    ];
    for (const tc of deniedCases) {
      expect(
        classifyWebAliasRequest(
          tc.method ?? "GET",
          tc.pathname ?? "/api/account/export",
          tc.headers,
          canonicalConfig,
          { trustedProxy: tc.trustedProxy, peer: tc.peer },
        ),
        tc.label,
      ).toBe("deny");
    }

    // Verified direct internal probes vs public/proxied traffic
    for (const [method, path, host, peer] of [
      ["GET", "/health", "127.0.0.1:3001", "127.0.0.1"],
      ["HEAD", "/health", "localhost:3001", "::ffff:127.0.0.1"],
      ["GET", "/ready", "api:3001", "172.18.0.5"],
      ["GET", "/internal/health", "127.0.0.1:3001", undefined],
    ] as const) {
      expect(
        classifyWebAliasRequest(method, path, { host }, canonicalConfig, {
          trustedProxy: false,
          peer,
        }),
        `direct probe ${method} ${path}`,
      ).toBe("internal-probe");
    }

    // Public peer, proxied headers, auth/origin headers, or external Host are NOT internal probes
    expect(
      isInternalHealthProbe(
        "GET",
        "/health",
        { host: "127.0.0.1:3001" },
        canonicalConfig!,
        "198.51.100.7",
      ),
    ).toBe(false);
    expect(
      classifyWebAliasRequest("GET", "/health", { host: "127.0.0.1:3001" }, canonicalConfig, {
        trustedProxy: false,
        peer: "198.51.100.7",
      }),
    ).toBe("deny");
    expect(
      classifyWebAliasRequest(
        "GET",
        "/health",
        { host: "api:3001", "x-forwarded-for": "198.51.100.7" },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("deny");
    expect(
      classifyWebAliasRequest(
        "GET",
        "/health",
        { host: "api:3001", "x-forwarded-host": "apex.example.test" },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("restricted");
    expect(
      classifyWebAliasRequest(
        "GET",
        "/internal/health",
        { host: "127.0.0.1:3001", cookie: "s=1" },
        canonicalConfig,
        { trustedProxy: false, peer: "127.0.0.1" },
      ),
    ).toBe("deny");
    expect(
      classifyWebAliasRequest("POST", "/health", { host: "127.0.0.1:3001" }, canonicalConfig, {
        trustedProxy: false,
        peer: "127.0.0.1",
      }),
    ).toBe("deny");

    // Native mobile requests (`Origin: rakazo://`) are governed by canonical apex or explicit transition
    expect(
      classifyWebAliasRequest(
        "POST",
        "/rpc/bootstrap",
        {
          host: "api:3001",
          "x-forwarded-host": "apex.example.test",
          origin: "rakazo://",
          authorization: "Bearer signed-session-token",
        },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("restricted");
    expect(
      classifyWebAliasRequest(
        "POST",
        "/rpc/bootstrap",
        {
          host: "api:3001",
          "x-forwarded-host": "legacy.example.test",
          origin: "rakazo://",
          authorization: "Bearer legacy-token",
        },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("transition");
    // Browser Sec-Fetch-Site or Cookie mixed with rakazo:// is rejected
    expect(
      classifyWebAliasRequest(
        "POST",
        "/rpc/bootstrap",
        {
          host: "api:3001",
          "x-forwarded-host": "apex.example.test",
          origin: "rakazo://",
          "sec-fetch-site": "cross-site",
        },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("deny");
    expect(
      classifyWebAliasRequest(
        "POST",
        "/rpc/bootstrap",
        {
          host: "api:3001",
          "x-forwarded-host": "apex.example.test",
          origin: "rakazo://",
          cookie: "s=1",
        },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toBe("deny");

    // Invitations: designated org always emits on canonical apex; other orgs emit on validated transition origin
    expect(
      webAliasInvitationUrl(
        "org_sf_fake",
        "inv_canonical_1",
        "https://apex.example.test",
        canonicalConfig,
      ),
    ).toBe("https://apex.example.test/join/inv_canonical_1");
    expect(
      runWithWebAliasTransitionOrigin("https://legacy.example.test", () =>
        webAliasInvitationUrl(
          "org_sf_fake",
          "inv_canonical_2",
          "https://apex.example.test",
          canonicalConfig,
        ),
      ),
    ).toBe("https://apex.example.test/join/inv_canonical_2");
    expect(
      runWithWebAliasTransitionOrigin("https://legacy.example.test", () =>
        webAliasInvitationUrl(
          "org_other_fake",
          "inv_other_1",
          "https://apex.example.test",
          canonicalConfig,
        ),
      ),
    ).toBe("https://legacy.example.test/join/inv_other_1");
    // Unconfigured/foreign transition origin is never trusted for invitation URLs
    expect(
      webAliasInvitationUrl(
        "org_other_fake",
        "inv_other_2",
        "https://apex.example.test",
        canonicalWithoutTransition,
        "https://evil.example.test",
      ),
    ).toBe("https://apex.example.test/join/inv_other_2");

    // Multiple transition origins: first configured entry is the default for non-reserved invites from the apex
    const multiTransition = loadWebAliasAccessConfig(
      {
        KOALA_WEB_ALIAS_ORIGIN: "https://apex.example.test",
        KOALA_WEB_ALIAS_ORGANIZATION_ID: "org_sf_fake",
        KOALA_WEB_ALIAS_SPACE_ID: "space_sf_fake",
        KOALA_WEB_ALIAS_ALLOWED_USER_IDS: "user_owner_fake",
        KOALA_WEB_ALIAS_TRANSITION_ORIGINS:
          "https://primary.example.test,https://legacy.example.test",
      },
      "https://apex.example.test",
    );
    expect(
      webAliasInvitationUrl(
        "org_other_fake",
        "inv_multi_1",
        "https://apex.example.test",
        multiTransition,
      ),
    ).toBe("https://primary.example.test/join/inv_multi_1");
    expect(
      webAliasInvitationUrl(
        "org_other_fake",
        "inv_multi_2",
        "https://apex.example.test",
        multiTransition,
        "https://legacy.example.test",
      ),
    ).toBe("https://legacy.example.test/join/inv_multi_2");
    expect(
      webAliasInvitationUrl(
        "org_other_fake",
        "inv_multi_3",
        "https://apex.example.test",
        multiTransition,
        "https://evil.example.test",
      ),
    ).toBe("https://primary.example.test/join/inv_multi_3");
    expect(
      webAliasSpaceInviteUrl("org_sf_fake", "tok_sf", "https://apex.example.test", multiTransition),
    ).toBe("https://apex.example.test/invite/tok_sf");
    expect(
      webAliasSpaceInviteUrl(
        "org_other_fake",
        "tok_other",
        "https://apex.example.test",
        multiTransition,
      ),
    ).toBe("https://primary.example.test/invite/tok_other");
    // Secondary alias mode: spaces/invites/* is forbidden on the alias, so reserved-org Space invites stay on canonicalWebOrigin
    expect(
      webAliasSpaceInviteUrl(
        "org_alias_test",
        "tok_secondary",
        "https://canonical.example.test",
        ALIAS_CONFIG,
      ),
    ).toBe("https://canonical.example.test/invite/tok_secondary");

    // resolveWebAliasSpaceInviteUrl skips DB when disabled and uses space.organizationId when active
    const findUnique = vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === "space_other"
        ? { organizationId: "org_other_fake" }
        : where.id === "space_sf"
          ? { organizationId: "org_sf_fake" }
          : null,
    );
    const fakePrisma = { space: { findUnique } } as never;
    expect(
      await resolveWebAliasSpaceInviteUrl(
        fakePrisma,
        "space_other",
        "tok_off",
        "https://apex.example.test",
        null,
      ),
    ).toBe("https://apex.example.test/invite/tok_off");
    expect(findUnique).not.toHaveBeenCalled();
    expect(
      await resolveWebAliasSpaceInviteUrl(
        fakePrisma,
        "space_other",
        "tok_on",
        "https://apex.example.test",
        multiTransition,
      ),
    ).toBe("https://primary.example.test/invite/tok_on");
    expect(
      await resolveWebAliasSpaceInviteUrl(
        fakePrisma,
        "space_sf",
        "tok_sf_on",
        "https://apex.example.test",
        multiTransition,
      ),
    ).toBe("https://apex.example.test/invite/tok_sf_on");
    expect(
      await resolveWebAliasSpaceInviteUrl(
        fakePrisma,
        "space_missing",
        "tok_missing",
        "https://apex.example.test",
        multiTransition,
      ),
    ).toBe("https://apex.example.test/invite/tok_missing");

    // resolveWebAliasRequest returns exact server-configured transitionOrigin only for trusted transition traffic
    expect(
      resolveWebAliasRequest(
        "POST",
        "/api/auth/request-password-reset",
        {
          host: "api:3001",
          "x-forwarded-host": "legacy.example.test",
          origin: "https://legacy.example.test",
        },
        canonicalConfig,
        { trustedProxy: true, peer: "172.18.0.2" },
      ),
    ).toEqual({ decision: "transition", transitionOrigin: "https://legacy.example.test" });
  });

  it("opens the chat bridge only for a listed canonical account", async () => {
    const canonical = {
      ...ALIAS_CONFIG,
      origin: "https://apex.example.test",
      host: "apex.example.test",
      isCanonicalOrigin: true as const,
      fullAccessUserIds: new Set(["user_owner_test"]),
    };
    const secondary = { ...ALIAS_CONFIG, fullAccessUserIds: new Set(["user_owner_test"]) };
    const sessionActor = vi.fn(async () => null);
    const app = new Hono();
    app.onError((error) => {
      if (error instanceof PilotPermissionError) {
        return new Response(JSON.stringify({ code: error.code }), { status: 404 });
      }
      return new Response(error.message, { status: 500 });
    });
    const bridge = chatRequest(
      {
        prisma: { $queryRaw: async () => [] } as never,
        origin: "https://apex.example.test",
        sessionUser: async () => ({ id: "user_owner_test", name: "Ada" }),
        sessionActor,
      },
      "bridge",
    );
    app.post(
      "/api/secondfire/chats/:chat/messages",
      bridge(async (c) => c.json({ ok: true })),
    );
    const call = (config: WebAliasAccessConfig, origin: string) =>
      runWithWebAliasAccess(config, () =>
        app.request("/api/secondfire/chats/11111111-1111-4111-8111-111111111111/messages", {
          method: "POST",
          headers: { origin, cookie: "s=1" },
        }),
      );
    const listed = await call(canonical, "https://apex.example.test");
    expect(listed.status).toBe(404);
    expect(await listed.json()).toEqual({ code: "KOALA_PERMISSION_REFUSED" });
    expect(sessionActor).not.toHaveBeenCalled();

    const unlistedBridge = chatRequest(
      {
        prisma: { $queryRaw: async () => [] } as never,
        origin: "https://apex.example.test",
        sessionUser: async () => ({ id: "user_secondfire", name: "Guest" }),
        sessionActor,
      },
      "bridge",
    );
    const guestApp = new Hono();
    guestApp.post(
      "/api/secondfire/chats/:chat/messages",
      unlistedBridge(async (c) => c.json({ ok: true })),
    );
    const guest = await runWithWebAliasAccess(canonical, () =>
      guestApp.request("/api/secondfire/chats/11111111-1111-4111-8111-111111111111/messages", {
        method: "POST",
        headers: { origin: "https://apex.example.test", cookie: "s=1" },
      }),
    );
    expect(guest.status).toBe(403);

    const pinned = await runWithWebAliasAccess(secondary, () =>
      app.request("/api/secondfire/chats/11111111-1111-4111-8111-111111111111/messages", {
        method: "POST",
        headers: { origin: "https://alias.example.test", cookie: "s=1" },
      }),
    );
    expect(pinned.status).toBe(403);
    expect(sessionActor).not.toHaveBeenCalled();
  });
});

describe("mixed pilotCanEnterSpace outcomes for one account", () => {
  const user = { id: "user_mixed", email: "mixed@example.test", emailVerified: true };
  const canonical: WebAliasAccessConfig = {
    ...ALIAS_CONFIG,
    origin: "https://apex.example.test",
    host: "apex.example.test",
    isCanonicalOrigin: true,
    allowedUserIds: new Set([user.id]),
  };
  const secondary: WebAliasAccessConfig = {
    ...ALIAS_CONFIG,
    allowedUserIds: new Set([user.id]),
  };

  function membershipPrisma(
    spaces: Array<{ spaceId: string; organizationId: string }>,
    order: "given" | "reversed",
  ) {
    const rows = order === "reversed" ? [...spaces].reverse() : [...spaces];
    return {
      spaceMember: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          const spaceId = where.spaceId as string | undefined;
          const organizationId = where.organizationId as string | undefined;
          const match = rows.find(
            (row) =>
              (!spaceId || row.spaceId === spaceId) &&
              (!organizationId || row.organizationId === organizationId),
          );
          return match ? { id: `sm_${match.spaceId}`, spaceId: match.spaceId } : null;
        }),
        findMany: vi.fn(async () =>
          rows.map((row) => ({
            id: `sm_${row.spaceId}`,
            spaceId: row.spaceId,
            organizationId: row.organizationId,
          })),
        ),
      },
      invitation: {
        findFirst: vi.fn(async () => ({ id: "inv_should_not_override_membership" })),
      },
      $queryRaw: vi.fn(async () => [{ visible: true }]),
    };
  }

  function admit(
    spaces: Array<{ spaceId: string; organizationId: string }>,
    allowed: string[],
    config: WebAliasAccessConfig,
    order: "given" | "reversed",
  ) {
    return hasWebAliasAdmission(membershipPrisma(spaces, order) as never, user, config, {
      canEnterSpace: async (actor) => allowed.includes(actor.spaceId),
    });
  }

  const sameOrg = [
    { spaceId: "space_denied_same", organizationId: "org_alias_test" },
    { spaceId: "space_allowed_same", organizationId: "org_alias_test" },
  ];
  const twoOrgs = [
    { spaceId: "space_alias_test", organizationId: "org_alias_test" },
    { spaceId: "space_other_test", organizationId: "org_other_test" },
  ];

  it("admits on the canonical apex when another Space in the same organization is enterable, in either order", async () => {
    for (const order of ["given", "reversed"] as const) {
      await expect(admit(sameOrg, ["space_allowed_same"], canonical, order), order).resolves.toBe(
        true,
      );
    }
  });

  it("admits on the canonical apex when an enterable Space is in another organization, in either order", async () => {
    for (const order of ["given", "reversed"] as const) {
      await expect(admit(twoOrgs, ["space_other_test"], canonical, order), order).resolves.toBe(
        true,
      );
    }
  });

  it("refuses the canonical apex when every Space is denied, and does not fall through to an invitation", async () => {
    for (const order of ["given", "reversed"] as const) {
      await expect(admit(twoOrgs, [], canonical, order), order).resolves.toBe(false);
      await expect(admit(sameOrg, [], canonical, order), order).resolves.toBe(false);
    }
  });

  it("keeps a secondary alias pinned to the designated Space", async () => {
    for (const order of ["given", "reversed"] as const) {
      await expect(
        admit(twoOrgs, ["space_other_test"], secondary, order),
        `${order} other only`,
      ).resolves.toBe(false);
      await expect(
        admit(twoOrgs, ["space_alias_test"], secondary, order),
        `${order} designated`,
      ).resolves.toBe(true);
      await expect(admit(twoOrgs, [], secondary, order), `${order} none`).resolves.toBe(false);
    }
  });
});

describe("mobile OTA manifest route on restricted alias", () => {
  it("allows GET and HEAD for /api/mobile-updates/manifest without a session, and refuses writes", () => {
    expect(isWebAliasHttpPathAllowed("GET", "/api/mobile-updates/manifest")).toBe(true);
    expect(isWebAliasHttpPathAllowed("HEAD", "/api/mobile-updates/manifest")).toBe(true);
    expect(isWebAliasHttpPathAllowed("POST", "/api/mobile-updates/manifest")).toBe(false);
  });
});
