import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { apiEmail } from "../email/email.js";
import { loadEnv } from "../env.js";
import { webAliasAccessMiddleware } from "./secondfire-web-alias.js";

describe("koala email change API wiring", () => {
  it("parses KOALA_EMAIL_CHANGE_ENABLED as opt-in false by default and enables EmailEmulator on loopback", async () => {
    const base = {
      DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/test",
      AUTH_SECRET: "offline-auth-secret-at-least-32-characters",
      API_HOST: "127.0.0.1",
      NODE_ENV: "development",
    };

    const defaultEnv = loadEnv(base);
    expect(defaultEnv.emailChangeEnabled).toBe(false);
    expect(defaultEnv.emailEmulator).toBe(false);
    expect(apiEmail(defaultEnv, { singleProcess: true }).email).toBeUndefined();

    const optedInEnv = loadEnv({
      ...base,
      KOALA_EMAIL_CHANGE_ENABLED: "true",
      EMAIL_EMULATOR: "true",
    });
    expect(optedInEnv.emailChangeEnabled).toBe(true);
    expect(optedInEnv.emailEmulator).toBe(true);

    const resolved = apiEmail(optedInEnv, { singleProcess: true });
    expect(resolved.localEmailEmulator).toBeDefined();
    expect(resolved.email).toBe(resolved.localEmailEmulator);

    await resolved.email!.send({
      to: "alice-new@example.test",
      subject: "Verify your new Secondfire email",
      html: "<p>Test</p>",
      text: "Test",
    });
    expect(resolved.localEmailEmulator!.sent).toHaveLength(1);
    expect(resolved.localEmailEmulator!.sent[0]?.to).toBe("alice-new@example.test");
  });

  it("blocks /api/auth/change-email, /verify-email, /confirm-identity, and /account-security on the restricted web alias", async () => {
    const app = new Hono();
    const alias = {
      origin: "https://alias.example.test",
      host: "alias.example.test",
      organizationId: "org_alias_test",
      spaceId: "space_alias_test",
      allowedUserIds: new Set(["user_owner_test"]),
    };
    app.use(
      "*",
      webAliasAccessMiddleware(alias, async () => true),
    );
    app.all("*", (c) => c.json({ ok: true }));

    for (const [method, path] of [
      ["POST", "/api/auth/change-email"],
      ["GET", "/api/auth/verify-email?token=abc"],
      ["POST", "/api/auth/confirm-identity"],
      ["GET", "/api/auth/account-security"],
    ] as const) {
      const aliasRes = await app.request(path, {
        method,
        headers: {
          host: "alias.example.test",
          origin: "https://alias.example.test",
        },
      });
      expect(aliasRes.status, `${method} ${path} on alias`).toBe(403);

      const canonicalRes = await app.request(path, {
        method,
        headers: {
          host: "canonical.example.test",
          origin: "https://canonical.example.test",
        },
      });
      expect(canonicalRes.status, `${method} ${path} on canonical`).toBe(200);
    }
  });
});
