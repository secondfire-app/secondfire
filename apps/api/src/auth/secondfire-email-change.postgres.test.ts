import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EmailEmulator } from "@secondfire/adapters";
import { runAsSystem } from "@secondfire/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AppHandles } from "../app.js";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;

const CANONICAL_ORIGIN = "http://127.0.0.1:5173";
const ALIAS_ORIGIN = "https://alias.example.test";

describe.skipIf(!databaseUrl)("koala change-email (postgres + local email emulator)", () => {
  let dataDir: string;
  let handles: AppHandles;

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "koala-email-change-"));
    vi.stubEnv("KOALA_WEB_ALIAS_ORIGIN", ALIAS_ORIGIN);
    vi.stubEnv("KOALA_WEB_ALIAS_ORGANIZATION_ID", "org_alias_placeholder");
    vi.stubEnv("KOALA_WEB_ALIAS_SPACE_ID", "space_alias_placeholder");
    vi.stubEnv("KOALA_WEB_ALIAS_ALLOWED_USER_IDS", "user_alias_placeholder");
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
      emailChangeEnabled: true,
      nodeEnv: "development",
    });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await handles?.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  function cookieFrom(response: Response): string {
    const raw = response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
    return raw
      .map((entry) => entry.split(";")[0]?.trim())
      .filter(Boolean)
      .join("; ");
  }

  it("changes email via local EmailEmulator while preserving user ID, verified status, and org/space roles", async () => {
    const email = `owner-${Date.now()}@example.test`;
    const newEmail = `owner-updated-${Date.now()}@example.test`;
    const password = "TestPassword123!";

    // Sign up on canonical origin -> provisions personal organization & space with owner role.
    const signUpRes = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: CANONICAL_ORIGIN },
      body: JSON.stringify({ email, password, name: "Owner Test" }),
    });
    expect(signUpRes.status).toBe(200);
    const cookie = cookieFrom(signUpRes);
    const created = (await signUpRes.json()) as { user: { id: string } };
    const userId = created.user.id;

    // Mark account verified and record initial org/space roles.
    const before = await runAsSystem("inspect account before email change", async () => {
      await handles.prisma.user.update({ where: { id: userId }, data: { emailVerified: true } });
      const orgMembers = await handles.prisma.member.findMany({
        where: { userId },
        select: { organizationId: true, role: true },
      });
      const spaceMembers = await handles.prisma.spaceMember.findMany({
        where: { userId },
        select: { spaceId: true, role: true },
      });
      return { orgMembers, spaceMembers };
    });
    expect(before.orgMembers.length).toBeGreaterThan(0);
    expect(before.spaceMembers.length).toBeGreaterThan(0);

    // Confirm identity on canonical origin.
    const confirmRes = await handles.app.request("/api/auth/confirm-identity", {
      method: "POST",
      headers: { "content-type": "application/json", origin: CANONICAL_ORIGIN, cookie },
      body: JSON.stringify({ password }),
    });
    expect(confirmRes.status).toBe(200);

    // Request email change -> captured by local EmailEmulator.
    expect(handles.email).toBeInstanceOf(EmailEmulator);
    const emulator = handles.email as EmailEmulator;
    const beforeCount = emulator.sent.length;
    const changeRes = await handles.app.request("/api/auth/change-email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: CANONICAL_ORIGIN, cookie },
      body: JSON.stringify({ newEmail, callbackURL: "/?settings=general" }),
    });
    expect(changeRes.status).toBe(200);

    const captured = emulator.sent.slice(beforeCount).find((msg) => msg.to === newEmail);
    expect(captured).toBeDefined();
    const linkMatch = (captured!.html ?? "").match(
      /http:\/\/127\.0\.0\.1:3100\/api\/auth\/verify-email[^"<\s]+/,
    );
    expect(linkMatch).toBeTruthy();
    const verifyUrl = new URL(linkMatch![0].replaceAll("&amp;", "&"));

    // Restricted web alias refuses both /change-email and /verify-email.
    const aliasChange = await handles.app.request("/api/auth/change-email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "alias.example.test",
        origin: ALIAS_ORIGIN,
        cookie,
      },
      body: JSON.stringify({ newEmail }),
    });
    expect(aliasChange.status).toBe(403);

    const aliasVerify = await handles.app.request(`/api/auth/verify-email${verifyUrl.search}`, {
      method: "GET",
      headers: { host: "alias.example.test", origin: ALIAS_ORIGIN, cookie },
    });
    expect(aliasVerify.status).toBe(403);

    // Complete verification on canonical origin.
    const verifyRes = await handles.app.request(`/api/auth/verify-email${verifyUrl.search}`, {
      method: "GET",
      headers: { origin: CANONICAL_ORIGIN, cookie },
    });
    expect(verifyRes.status).toBe(302);
    expect(verifyRes.headers.get("location")).toBe(`${CANONICAL_ORIGIN}/?settings=general`);

    // Verify DB preserves user.id, emailVerified=true, organization roles, and space roles.
    const after = await runAsSystem("inspect account after email change", async () => {
      const user = await handles.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const orgMembers = await handles.prisma.member.findMany({
        where: { userId },
        select: { organizationId: true, role: true },
      });
      const spaceMembers = await handles.prisma.spaceMember.findMany({
        where: { userId },
        select: { spaceId: true, role: true },
      });
      return { user, orgMembers, spaceMembers };
    });
    expect(after.user.id).toBe(userId);
    expect(after.user.email).toBe(newEmail);
    expect(after.user.emailVerified).toBe(true);
    expect(after.orgMembers).toEqual(before.orgMembers);
    expect(after.spaceMembers).toEqual(before.spaceMembers);
  });
});
