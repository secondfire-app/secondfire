import type { Prisma } from "./client.js";

/** Inherit a request, never the creator's identity alone. Clearing its message revokes the link. */
export async function koalaUseWakeSource(
  db: Pick<Prisma.TransactionClient, "run">,
  target: { spaceId: string; userId: string; botId: string; threadId: string },
  source: { runId: string } | { operationKey: string },
) {
  const parent = await db.run.findFirst({
    where: {
      spaceId: target.spaceId,
      userId: target.userId,
      botId: target.botId,
      threadId: target.threadId,
      ...("runId" in source
        ? { id: source.runId }
        : { effects: { some: { idempotencyKey: source.operationKey } } }),
      trigger: {
        in: [
          "user",
          "resume",
          "reaction",
          "follow_up",
          "media",
          "purchase",
          "cloud_agent",
          "call_end",
          "skill",
        ],
      },
      sourceMessage: { role: "user", authorUserId: target.userId, threadId: target.threadId },
    },
    select: { sourceMessageId: true },
  });
  return parent?.sourceMessageId ?? null;
}
