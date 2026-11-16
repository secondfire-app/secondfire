import { expect, it, vi } from "vitest";
import { createRunExecutor } from "./koala-access-executor.test-support.js";

it("supplies the additive table to old executor fakes without replacing an explicit fixture", async () => {
  const prisma = {} as { chatModelPreference?: { findFirst: () => Promise<unknown> } };
  createRunExecutor({ prisma } as never);
  await expect(prisma.chatModelPreference?.findFirst()).resolves.toBeNull();
  const table = { findFirst: vi.fn(async () => ({ id: "personal" })) };
  const explicit = { chatModelPreference: table };
  createRunExecutor({ prisma: explicit } as never);
  expect(explicit.chatModelPreference).toBe(table);
  await expect(table.findFirst()).resolves.toEqual({ id: "personal" });
});
