import type { Auth } from "@secondfire/auth";
import type { PrismaClient } from "@secondfire/db";
import { afterEach, expect, it, vi } from "vitest";
import { requestSessions } from "./request-session.js";
import { watchCallAccess } from "./watch-call-access.js";

afterEach(() => vi.unstubAllEnvs());

it("rechecks space visibility when a watch answers after guest access was withdrawn", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const user = { id: "guest", email: "guest@example.test" };
  const session = { id: "session" };
  let visible = true;
  const prisma = {
    spaceMember: { findFirst: async () => ({ spaceId: "office", space: { pausedAt: null } }) },
    session: { findFirst: async () => ({ ...session, user }) },
    $queryRaw: async () => [{ visible }],
  } as unknown as PrismaClient;
  const auth = {
    api: { getSession: async () => ({ headers: new Headers(), response: { user, session } }) },
  } as unknown as Auth;
  const access = watchCallAccess({
    authSecret: "test-only",
    prisma,
    sessions: requestSessions({ auth, prisma }),
  });
  const url = "https://app.example.test/api/voice/live";
  const issued = await access.issue(
    new Request(url, { headers: { "x-rakazo-space-id": "office" } }),
  );
  const request = new Request(url, { headers: { authorization: `Bearer ${issued?.credential}` } });
  await expect(access.callActor(request)).resolves.toMatchObject({ userId: user.id });
  visible = false;
  await expect(access.callActor(request)).resolves.toBeNull();
});
