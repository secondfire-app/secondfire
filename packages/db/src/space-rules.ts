import { isSpaceRulesDocument, SPACE_RULES_PATH } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";

export function spaceRulesDocumentId(spaceId: string): string {
  return `space-rules:${spaceId}`;
}

/** Seed once, including on concurrent Memory opens, without overwriting a person's edits. */
export async function ensureSpaceRulesDocument(
  prisma: Pick<PrismaClient, "memoryDocument">,
  actor: { spaceId: string; userId: string },
): Promise<void> {
  const where = { spaceId: actor.spaceId, scope: "user", botId: null, path: SPACE_RULES_PATH };
  const agentWritten = { ...where, revisions: { some: { sourceRunId: { not: null } } } };
  const legacy = await prisma.memoryDocument.findMany({
    where,
    select: {
      id: true,
      revisions: { where: { sourceRunId: { not: null } }, select: { id: true }, take: 1 },
    },
  });
  for (const document of legacy) {
    if (document.revisions.length === 0) continue;
    // Keep the id (also used by encryption) and all revisions; only move the path.
    await prisma.memoryDocument.updateMany({
      where: { ...agentWritten, id: document.id },
      data: { path: `RULES.agent-saved.${document.id}.md` },
    });
  }
  const existing = await prisma.memoryDocument.findFirst({ where });
  if (existing) return;
  // The existing compound index permits duplicate NULL botIds. The primary key
  // makes concurrent empty seeds converge without a schema change.
  let id = spaceRulesDocumentId(actor.spaceId);
  for (;;) {
    const collision = await prisma.memoryDocument.findUnique({ where: { id } });
    if (!collision) break;
    if (collision.spaceId === actor.spaceId && isSpaceRulesDocument(collision)) return;
    // A legacy document may occupy the seed id after being moved aside.
    id += ":rules";
  }
  await prisma.memoryDocument.createMany({
    data: {
      id,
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
