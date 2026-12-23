import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AppHandles } from "../app.js";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;

const CANONICAL_ORIGIN = "http://127.0.0.1:5173";
const ALIAS_ORIGIN = "https://alias.example.test";
const FOREIGN_ORIGIN = "https://elsewhere.example.test";

describe.skipIf(!databaseUrl)("old route names on the real API", () => {
  let dataDir: string;
  let handles: AppHandles;
  let cookie = "";

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "secondfire-route-alias-"));
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("KOALA_JOHNNY_ENABLED", "true");
    vi.stubEnv("SECONDFIRE_WEB_ALIAS_ORIGIN", ALIAS_ORIGIN);
    vi.stubEnv("SECONDFIRE_WEB_ALIAS_ORGANIZATION_ID", "org_alias_placeholder");
    vi.stubEnv("SECONDFIRE_WEB_ALIAS_SPACE_ID", "space_alias_placeholder");
    vi.stubEnv("SECONDFIRE_WEB_ALIAS_ALLOWED_USER_IDS", "user_alias_placeholder");
    handles = await createApp({
      databaseUrl: databaseUrl!,
      dataDir,
      apiHost: "127.0.0.1",
      webOrigin: CANONICAL_ORIGIN,
      apiUrl: "http://127.0.0.1:3100",
      authUrl: "http://127.0.0.1:3100",
      extraAuthOrigins: [ALIAS_ORIGIN],
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      signupAllowlist: "",
      emailEmulator: true,
      nodeEnv: "development",
    });
    const signUp = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: CANONICAL_ORIGIN },
      body: JSON.stringify({
        email: `alias-${Date.now()}@example.test`,
        password: "TestPassword123!",
        name: "Alias Test",
      }),
    });
    expect(signUp.status).toBe(200);
    cookie = signUp.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await handles?.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  /** Calls the old and the new name the same way and returns what a caller can see of each. */
  async function bothNames(oldPath: string, newPath: string, init: () => RequestInit) {
    const seen = async (path: string) => {
      const response = await handles.app.request(path, init());
      const headers = [...response.headers]
        .filter(([name]) => name.startsWith("access-control-") || name === "content-type")
        .sort();
      return { status: response.status, headers, body: await response.text() };
    };
    const [old, current] = [await seen(oldPath), await seen(newPath)];
    expect(old).toEqual(current);
    return current;
  }

  const api = (path: string, init: () => RequestInit) =>
    bothNames(`/api/koala-pilot${path}`, `/api/secondfire${path}`, init);

  it("refuses a caller without a session the same way", async () => {
    const { status } = await api("/menu", () => ({ headers: { origin: CANONICAL_ORIGIN } }));
    expect(status).toBe(401);
  });

  it("answers a signed-in caller the same way", async () => {
    const { status } = await api("/menu", () => ({
      headers: { origin: CANONICAL_ORIGIN, cookie },
    }));
    expect(status).toBe(200);
  });

  it("applies the same CORS answer to the allowed origin and to a foreign one", async () => {
    const write = (origin: string) => () => ({
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({}),
    });
    const allowed = await api("/model-grants", write(CANONICAL_ORIGIN));
    expect(allowed.headers).toContainEqual(["access-control-allow-origin", CANONICAL_ORIGIN]);
    const foreign = await api("/model-grants", write(FOREIGN_ORIGIN));
    expect(foreign.status).toBe(403);
    expect(foreign.body).toContain("Origine non ammessa.");
    expect(foreign.headers.map(([name]) => name)).not.toContain("access-control-allow-origin");
  });

  it("applies the same body limit", async () => {
    const { status } = await api("/model-grants", () => ({
      method: "POST",
      headers: { "content-type": "application/json", origin: CANONICAL_ORIGIN, cookie },
      body: JSON.stringify({ padding: "x".repeat(4096) }),
    }));
    expect(status).toBe(413);
  });

  it("refuses the Johnny bridge to an account that is not Johnny the same way", async () => {
    const refused = await bothNames("/rpc/koalaJohnny/note", "/rpc/secondfireJohnny/note", () => ({
      method: "POST",
      headers: { "content-type": "application/json", origin: CANONICAL_ORIGIN, cookie },
      body: JSON.stringify({ json: { note: "test" } }),
    }));
    // The bridge's own answer, not the router's: the route exists under both names.
    expect(refused.status).toBe(404);
    expect(refused.body).toContain("Elemento non trovato.");
  });

  it("treats the old name like the new one on the restricted web alias", async () => {
    const onAlias = (method: string) => () => ({
      method,
      headers: {
        "content-type": "application/json",
        host: "alias.example.test",
        origin: ALIAS_ORIGIN,
        cookie,
      },
      ...(method === "POST" ? { body: JSON.stringify({}) } : {}),
    });
    // The alias lets this read through to the session check, which does not know this account there.
    const read = await api("/menu", onAlias("GET"));
    expect(read.status).toBe(401);
    const write = await api("/model-grants", onAlias("POST"));
    expect(write.status).toBe(403);
  });
});
