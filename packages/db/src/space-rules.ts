import { SPACE_RULES_PATH } from "@rakazo/contracts";
import type { PrismaClient } from "./client.js";

export function spaceRulesDocumentId(spaceId: string): string {
  return `space-rules:${spaceId}`;
}

/** Seed once, including on concurrent Memory opens, without overwriting a person's edits. */
export async function ensureSpaceRulesDocument(
  prisma: Pick<PrismaClient, "memoryDocument">,
  actor: { spaceId: string; userId: string },
): Promise<void> {
  const existing = await prisma.memoryDocument.findFirst({
    where: { spaceId: actor.spaceId, scope: "user", botId: null, path: SPACE_RULES_PATH },
  });
  if (existing) return;
  // The existing compound index permits duplicate NULL botIds. The primary key
  // makes concurrent empty seeds converge without a schema change.
  await prisma.memoryDocument.createMany({
    data: {
      id: spaceRulesDocumentId(actor.spaceId),
      spaceId: actor.spaceId,
      userId: actor.userId,
      scope: "user",
      botId: null,
      path: SPACE_RULES_PATH,
      content: "",
    },
    skipDuplicates: true,
  });
}
