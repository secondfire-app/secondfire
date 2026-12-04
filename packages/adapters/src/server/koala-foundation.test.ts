import type { PrismaClient } from "@rakazo/db";
import { beforeEach, expect, it, vi } from "vitest";
import { InMemoryRealtimeFanout } from "../notifications/realtime.js";
import { startServerFoundation } from "./server-foundation.js";

const checks = vi.hoisted(() => ({ access: vi.fn(), secrets: vi.fn() }));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  requireRuntimeDatabaseAccess: checks.access,
}));
vi.mock("../secrets/secret-store-factory.js", () => ({ createSecretStore: checks.secrets }));

beforeEach(() => vi.clearAllMocks());

it.each(["runtime login bypasses row security", "Koala table has no access barrier"])(
  "refuses the extracted server startup before secrets when %s",
  async (reason) => {
    const failure = new Error(reason);
    checks.access.mockRejectedValueOnce(failure);
    const prisma = {} as PrismaClient;
    await expect(
      startServerFoundation({
        prisma,
        realtime: new InMemoryRealtimeFanout(),
        encryptionKey: "invented-encryption-key-at-least-32-characters",
        runningExperiments: undefined,
      }),
    ).rejects.toBe(failure);
    expect(checks.access).toHaveBeenCalledExactlyOnceWith(prisma);
    expect(checks.secrets).not.toHaveBeenCalled();
  },
);
