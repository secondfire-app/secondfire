import { createRouterClient } from "@orpc/server";
import type { Actor } from "@secondfire/contracts";
import { afterEach, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router-test-support.js";

afterEach(() => vi.unstubAllEnvs());

it("reports skill creation access for the active Space only when the pilot is on", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const memberSpace = "member-space";
  const guestSpace = "guest-space";
  const prisma = {
    user: {
      findFirst: async () => null,
      findUniqueOrThrow: async () => ({ email: "sample@example.test", name: "Sample user" }),
    },
    deploymentSettings: { findUnique: async () => null },
    userModelPreference: { findFirst: async () => null },
    $queryRaw: async (sql: TemplateStringsArray, spaceId: string) =>
      sql.join("?").includes("secondfire_pilot_insider(")
        ? [{ allowed: spaceId === memberSpace }]
        : [],
  };
  const router = createRouter({
    prisma,
    env: { defaultProvider: "fake", defaultModel: "fake-model", sandboxProvider: "fake" },
  } as unknown as RouterDeps);
  const readMe = (spaceId: string) => {
    const actor: Actor = {
      userId: "sample-user",
      email: "sample@example.test",
      spaceId,
      isDeploymentOwner: false,
    };
    return createRouterClient(router, { context: { actor } }).me();
  };

  await expect(readMe(guestSpace)).resolves.toMatchObject({
    canCreateSkills: false,
    collectionsEnabled: false,
  });
  await expect(readMe(memberSpace)).resolves.toMatchObject({
    canCreateSkills: true,
    collectionsEnabled: true,
  });

  vi.stubEnv("SECONDFIRE_DISABLED_WORKSPACE_APPS", "collections");
  await expect(readMe(memberSpace)).resolves.toMatchObject({ collectionsEnabled: false });

  vi.stubEnv("KOALA_PILOT", "0");
  await expect(readMe(memberSpace)).resolves.not.toHaveProperty("canCreateSkills");
});
