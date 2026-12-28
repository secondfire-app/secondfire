import type { PrismaClient } from "@secondfire/db";
import { expect, it, vi } from "vitest";
import { exportChat } from "./chat-export.js";
import type { ThreadTarget } from "./thread-target.js";

it("refuses a restricted thread before gathering its Markdown messages", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  try {
    const count = vi.fn();
    const prisma = {
      thread: { findFirst: async () => ({ id: "fixture-thread" }) },
      message: { count, findMany: async () => [] },
      $queryRaw: async () => [{ level: "riservato" }],
    } as unknown as PrismaClient;
    await expect(
      exportChat(prisma, { spaceId: "fixture-space", userId: "fixture-person" }, {
        threadId: "fixture-thread",
      } as ThreadTarget),
    ).rejects.toMatchObject({ kind: "FORBIDDEN" });
    expect(count).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
