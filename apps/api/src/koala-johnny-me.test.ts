import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

// Koala fork, collaudo 21/11/2026: the screens learn from «me» whether the installation turned
// Johnny on, so an agent's tools list «Call Johnny» only then and «@» puts Johnny first.
function meWith(env: Record<string, unknown>) {
  const actor = {
    spaceId: "space-1",
    userId: "user-1",
    email: "user@example.test",
    isDeploymentOwner: false,
  };
  const prisma = {
    user: {
      findUniqueOrThrow: vi.fn(async () => ({
        email: "user@rakazo.test",
        name: "Test",
        avatarStyle: "robot",
        secrets: [],
      })),
    },
    userModelPreference: { findFirst: vi.fn(async () => null) },
    spaceSettingOverride: { findUnique: vi.fn(async () => null) },
    spaceMember: { findUnique: vi.fn(async () => null) },
    userModelRoleChoice: { findMany: vi.fn(async () => []) },
    deploymentSettings: { findUnique: vi.fn(async () => null) },
  };
  const deps = {
    prisma,
    env: { defaultProvider: "fake", defaultModel: "fake-model", sandboxProvider: "fake", ...env },
  } as unknown as RouterDeps;
  return createRouterClient(createRouter(deps), { context: { actor } }).me();
}

describe("me and Johnny's switch", () => {
  it("says Johnny is on when the installation turned him on", async () => {
    await expect(meWith({ koalaJohnnyEnabled: true })).resolves.toHaveProperty(
      "koalaJohnnyEnabled",
      true,
    );
  });

  it("says nothing of Johnny while he is off", async () => {
    const me = await meWith({});
    expect(me).not.toHaveProperty("koalaJohnnyEnabled");
    const off = await meWith({ koalaJohnnyEnabled: false });
    expect(off).not.toHaveProperty("koalaJohnnyEnabled");
  });
});
