import type { PrismaClient } from "@secondfire/db";
import { afterEach, expect, it, vi } from "vitest";
import { assertPersonalConnectionAllowed } from "./model-grants.js";

const actor = { userId: "user-1", spaceId: "space-1" };

afterEach(() => vi.unstubAllEnvs());

it("refuses a personal connection when the company turned personal models off", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const prisma = { $queryRaw: vi.fn(async () => [{ enabled: false }]) } as unknown as PrismaClient;
  await expect(assertPersonalConnectionAllowed(prisma, actor)).rejects.toThrow(
    "L’azienda ha disattivato i modelli personali.",
  );
});

it("allows a personal connection when the pilot is off", async () => {
  vi.stubEnv("KOALA_PILOT", "0");
  const prisma = { $queryRaw: vi.fn() } as unknown as PrismaClient;
  await expect(assertPersonalConnectionAllowed(prisma, actor)).resolves.toBeUndefined();
  expect(prisma.$queryRaw).not.toHaveBeenCalled();
});

it("allows a personal connection when the company left personal models on", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const prisma = { $queryRaw: vi.fn(async () => [{ enabled: true }]) } as unknown as PrismaClient;
  await expect(assertPersonalConnectionAllowed(prisma, actor)).resolves.toBeUndefined();
});
