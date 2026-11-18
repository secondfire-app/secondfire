import { vi } from "vitest";

// Keep the real executor; legacy fakes only gain the fork's additive empty table.
vi.mock("../packages/adapters/src/runs/executor/executor.js", async (original) => {
  const module =
    await original<typeof import("../packages/adapters/src/runs/executor/executor.js")>();
  return {
    ...module,
    createRunExecutor: (...args: Parameters<typeof module.createRunExecutor>) => {
      const prisma = args[0].prisma as unknown as {
        chatModelPreference?: unknown;
        steeringMessage?: { findFirst?: unknown };
      };
      prisma.chatModelPreference ??= { findFirst: vi.fn(async () => null) };
      prisma.steeringMessage ??= {};
      prisma.steeringMessage.findFirst ??= vi.fn(async () => null);
      return module.createRunExecutor(...args);
    },
  };
});

// Keep the real boundary; legacy router/auth fakes gain an empty consultant table.
vi.mock("../apps/api/src/consultant-access.js", async (original) => {
  const module = await original<typeof import("../apps/api/src/consultant-access.js")>();
  const { withEmptyConsultantAccounts } = await import(
    "../packages/testkit/src/consultant-fixtures.js"
  );
  return {
    ...module,
    guardConsultantRpc: (...args: Parameters<typeof module.guardConsultantRpc>) => {
      args[0] = withEmptyConsultantAccounts(args[0]);
      return module.guardConsultantRpc(...args);
    },
  };
});
vi.mock("../packages/auth/src/index.js", async (original) => {
  const module = await original<typeof import("../packages/auth/src/index.js")>();
  const { withEmptyConsultantAccounts } = await import(
    "../packages/testkit/src/consultant-fixtures.js"
  );
  return {
    ...module,
    createAuth: (...args: Parameters<typeof module.createAuth>) => {
      args[0] = withEmptyConsultantAccounts(args[0]);
      return module.createAuth(...args);
    },
  };
});
