import { vi } from "vitest";

// Keep the real executor; legacy fakes only gain the fork's additive empty table.
vi.mock("../packages/adapters/src/executor.js", async (original) => {
  const module = await original<typeof import("../packages/adapters/src/executor.js")>();
  return {
    ...module,
    createRunExecutor: (...args: Parameters<typeof module.createRunExecutor>) => {
      const prisma = args[0].prisma as unknown as { chatModelPreference?: unknown };
      prisma.chatModelPreference ??= { findFirst: vi.fn(async () => null) };
      return module.createRunExecutor(...args);
    },
  };
});
