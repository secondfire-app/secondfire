import type { Prisma } from "@secondfire/db";
import { expect, it, vi } from "vitest";
import { readPublicTaskWithRun } from "./public-task.js";

it("keeps the latest run for callbacks while hiding replies from Reserved tasks", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const createdAt = new Date("2026-11-25T12:00:00Z");
  const owner = { taskId: "task-1", userId: "user-1", spaceId: "space-1" };
  const threadId = "thread-1";
  const reply = "Example task reply";
  let restricted = false;
  const prisma = {
    run: {
      findFirst: async () => ({
        id: "run-1",
        taskId: owner.taskId,
        threadId,
        botId: "bot-1",
        createdAt,
        updatedAt: createdAt,
        status: "completed",
      }),
    },
    message: {
      findMany: async () => [{ id: "message-1", blocks: [{ kind: "text", text: reply }] }],
    },
    $queryRaw: async () => (restricted ? [{ id: threadId }] : []),
  } as unknown as Prisma.TransactionClient;

  await expect(readPublicTaskWithRun(prisma, owner)).resolves.toMatchObject({
    task: { status: "completed", output: reply },
  });
  restricted = true;
  await expect(readPublicTaskWithRun(prisma, owner)).resolves.toMatchObject({
    task: { status: "completed", output: "", question: null },
    run: { id: "run-1", createdAt },
  });
});
