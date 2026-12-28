import { createAuth } from "@secondfire/auth";
import { createDb } from "@secondfire/db";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { loadEnv } from "../env.js";
import { mountAuthCapabilities } from "./auth-capabilities.js";

it("advertises closed registration on a self-hosted web server", async () => {
  const databaseUrl = "postgres://rakazo:fixture@127.0.0.1:5433/rakazo";
  const { prisma, pool } = createDb(databaseUrl);
  try {
    const app = new Hono();
    const env = loadEnv({ NODE_ENV: "test", DATABASE_URL: databaseUrl, SIGNUPS_ENABLED: "false" });
    const auth = createAuth(prisma, {
      baseURL: env.webOrigin,
      webOrigin: env.webOrigin,
      secret: "fake-auth-secret-at-least-32-characters",
      signupsEnabled: env.signupsEnabled,
      signupAllowlist: env.signupAllowlist,
    });
    mountAuthCapabilities(app, { env, auth, email: undefined, billing: undefined, prisma });

    const response = await app.request("/api/auth/capabilities");
    expect(await response.json()).toMatchObject({ registrationOpen: false, passwordAuth: true });
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
});
