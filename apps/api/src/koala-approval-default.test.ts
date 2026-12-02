import { createRouterClient } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const base = {
  DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:5433/fixture",
  NODE_ENV: "test",
};
const actor: Actor = {
  userId: "person",
  spaceId: "space",
  email: "person@example.test",
  isDeploymentOwner: false,
};
function setup(
  mode?: "ask" | "auto",
  initial: { enabled: boolean; skipApprovals: boolean } | null = null,
  spaceInitial: typeof initial = null,
  spaceOverride = false,
) {
  const table = (initial: { enabled: boolean; skipApprovals: boolean } | null) => {
    let row = initial;
    return {
      findUnique: async () => row,
      upsert: async ({
        create,
        update,
      }: {
        create: typeof initial;
        update: Partial<NonNullable<typeof initial>>;
      }) => {
        row = row
          ? {
              ...row,
              ...Object.fromEntries(
                Object.entries(update).filter(([, value]) => value !== undefined),
              ),
            }
          : create;
        return row;
      },
    };
  };
  const prisma = {
    userModelCredential: { findFirst: async () => null },
    spaceMember: { findUnique: async () => null },
    organizationModelConnection: { findMany: async () => [] },
    spaceSettingOverride: { findUnique: async () => (spaceOverride ? { enabled: true } : null) },
    userActionAutoReviewPreference: table(initial),
    actionAutoReviewPreference: table(spaceInitial),
    userActionApprovalRule: { findMany: async () => [] },
    actionApprovalRule: { findMany: async () => [] },
    userModelRoleChoice: { findMany: async () => [] },
    spaceModelRoleChoice: { findMany: async () => [] },
    $queryRaw: async () => [{ locked: 1 }],
    $transaction: async (work: (tx: unknown) => unknown) => work(prisma),
  };
  const api = createRouterClient(
    createRouter({
      prisma,
      events: {},
      env: { defaultApprovalMode: mode },
    } as unknown as RouterDeps),
    { context: { actor } as never },
  );
  return { get: api.autoReview.get, set: api.autoReview.set, rules: api.approvalRules };
}
describe("Koala approval default in settings", () => {
  it.each([undefined, "auto", "ask"] as const)("validates API startup mode %s", (mode) => {
    const env = loadEnv({ ...base, KOALA_DEFAULT_APPROVAL_MODE: mode });
    expect(Reflect.get(env, "defaultApprovalMode")).toBe(mode);
  });
  it.each(["never", "ASK", "invalid"])("rejects invalid API mode %s", (mode) => {
    expect(() => loadEnv({ ...base, KOALA_DEFAULT_APPROVAL_MODE: mode })).toThrow(
      "KOALA_DEFAULT_APPROVAL_MODE",
    );
  });
  it.each([
    [undefined, "auto"],
    ["auto", "auto"],
    ["ask", "ask"],
  ] as const)("shows %s as %s without a saved row", async (mode, expected) => {
    await expect(setup(mode).get({})).resolves.toMatchObject({
      mode: expected,
      skipApprovals: false,
    });
  });
  it.each(["ask", "auto", "never"] as const)("lets a person save and retain %s", async (mode) => {
    const api = setup("ask");
    await expect(api.set({ mode })).resolves.toHaveProperty("mode", mode);
    await expect(api.get({})).resolves.toHaveProperty("mode", mode);
  });
  it.each([undefined, "auto", "ask"] as const)(
    "uses the same deployment default %s for integration tool permissions",
    async (mode) => {
      await expect(setup(mode).rules.effective({})).resolves.toMatchObject({
        mode: mode ?? "auto",
        rules: [],
        target: { scope: "account", spaceId: actor.spaceId },
      });
    },
  );
  it.each([false, true])(
    "keeps the effective saved mode for tool permissions (space override: %s)",
    async (spaceOverride) => {
      await expect(
        setup(
          "ask",
          { enabled: false, skipApprovals: true },
          { enabled: true, skipApprovals: false },
          spaceOverride,
        ).rules.effective({}),
      ).resolves.toHaveProperty("mode", spaceOverride ? "auto" : "never");
    },
  );
  it("uses Ask for omitted fields on the first legacy partial save", async () => {
    await expect(setup("ask").set({ skipApprovals: false })).resolves.toHaveProperty("mode", "ask");
  });
  it.each(["account", "space"] as const)("honors saved Auto in %s", async (scope) => {
    await expect(
      setup(
        "ask",
        scope === "account" ? { enabled: true, skipApprovals: false } : null,
        scope === "space" ? { enabled: true, skipApprovals: false } : null,
      ).get({ scope }),
    ).resolves.toHaveProperty("mode", "auto");
  });
});

it("keeps account and space writes independent", async () => {
  const api = setup(
    "ask",
    { enabled: true, skipApprovals: false },
    { enabled: false, skipApprovals: true },
  );
  await expect(api.get({ scope: "account" })).resolves.toHaveProperty("mode", "auto");
  await expect(api.get({ scope: "space" })).resolves.toHaveProperty("mode", "never");
  await api.set({ scope: "space", mode: "ask" });
  await expect(api.get({ scope: "account" })).resolves.toHaveProperty("mode", "auto");
  await expect(api.get({ scope: "space" })).resolves.toHaveProperty("mode", "ask");
  await api.set({ scope: "account", mode: "never" });
  await expect(api.get({ scope: "space" })).resolves.toHaveProperty("mode", "ask");
});
it.each([undefined, "auto", "ask"] as const)(
  "uses %s only for a missing space override row",
  async (mode) => {
    await expect(
      setup(mode, { enabled: false, skipApprovals: true }, null, true).get({}),
    ).resolves.toHaveProperty("mode", mode ?? "auto");
  },
);
