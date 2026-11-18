import { describe, expect, it } from "vitest";
import { runRuntimeEnvFromProcess } from "./runs/assembly/run-runtime.js";
import { createRunTrustLoaders } from "./runs/assembly/run-trust.js";
import type { ExecutorDeps } from "./runs/executor/executor-deps.js";

const savedModes = [
  { enabled: false, skipApprovals: false },
  { enabled: true, skipApprovals: false },
  { enabled: false, skipApprovals: true },
];
function loaders(
  mode?: string,
  row: (typeof savedModes)[number] | null = null,
  spaceRow: typeof row = null,
  spaceOverride = false,
) {
  const rules = ["always_allow", "require_approval", "deny"].map((effect) => ({
    effect,
    matchKind: "tool",
    matchValue: "send_email",
  }));
  return createRunTrustLoaders(
    {
      defaultApprovalMode: mode,
      prisma: {
        spaceSettingOverride: {
          findUnique: async () => (spaceOverride ? { enabled: true } : null),
        },
        actionAutoReviewPreference: { findUnique: async () => spaceRow },
        userActionAutoReviewPreference: { findUnique: async () => row },
        userActionApprovalRule: { findMany: async () => rules },
      },
    } as unknown as ExecutorDeps,
    {
      run: { userId: "person", spaceId: "space", trigger: "message" },
      runId: "run",
      botId: "bot",
      taskPrompt: "",
      ownerStartedRun: true,
      messagingChannelRun: false,
      sourceMessage: null,
      connectedPlugins: [],
    },
  );
}
describe("Koala default approval mode", () => {
  it.each([undefined, "auto"])("preserves Auto with %s", async (mode) => {
    expect(await loaders(mode).loadAutoReviewPreference()).toEqual(savedModes[1]);
  });
  it("starts an undecided person in Ask", async () => {
    expect(await loaders("ask").loadAutoReviewPreference()).toEqual(savedModes[0]);
  });
  it.each(savedModes)("preserves a saved choice %j", async (row) => {
    expect(await loaders("ask", row).loadAutoReviewPreference()).toEqual(row);
  });
  it("keeps all saved rules and their order", async () => {
    expect(await loaders("ask").loadApprovalRules()).toEqual(await loaders().loadApprovalRules());
  });
  it.each(["ask", "auto"])("validates worker mode %s at startup", (mode) => {
    expect(
      runRuntimeEnvFromProcess({ NODE_ENV: "test", KOALA_DEFAULT_APPROVAL_MODE: mode }),
    ).toHaveProperty("defaultApprovalMode", mode);
  });
  it.each(["never", "ASK", "invalid"])("rejects invalid worker mode %s", (mode) => {
    expect(() =>
      runRuntimeEnvFromProcess({ NODE_ENV: "test", KOALA_DEFAULT_APPROVAL_MODE: mode }),
    ).toThrow("KOALA_DEFAULT_APPROVAL_MODE");
  });
});

it("uses the distinct space preference only when overridden", async () => {
  expect(
    await loaders("ask", savedModes[1], savedModes[2], true).loadAutoReviewPreference(),
  ).toEqual(savedModes[2]);
  expect(
    await loaders("ask", savedModes[1], savedModes[2], false).loadAutoReviewPreference(),
  ).toEqual(savedModes[1]);
});
it.each([undefined, "auto", "ask"])(
  "defaults a missing space row to %s independently of account",
  async (mode) => {
    expect(await loaders(mode, savedModes[2], null, true).loadAutoReviewPreference()).toEqual(
      mode === "ask" ? savedModes[0] : savedModes[1],
    );
  },
);
