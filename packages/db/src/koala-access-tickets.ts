import type { Prisma, PrismaClient } from "./client.js";
import { koalaAccessForBot } from "./koala-access.js";

type Scope = { spaceId: string; userId?: string };
async function visibleIds(db: Pick<PrismaClient, "$queryRaw">, scope: Scope) {
  if (!scope.userId) return [];
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM bots WHERE "spaceId"=${scope.spaceId}
      AND id IN (SELECT bot_id FROM koala_effective_bot_access_rows(${scope.userId},NULL,false) WHERE access->>'level'<>'hidden')`;
  return rows.map((row) => row.id);
}

/** Explicit predicates also protect callers using a system connection. */
export async function koalaTicketWhere(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: Scope,
): Promise<Prisma.TicketWhereInput> {
  const ids = await visibleIds(db, scope);
  return {
    AND: [
      { OR: [{ assigneeBotId: null }, { assigneeBotId: { in: ids } }] },
      { OR: [{ createdByBotId: null }, { createdByBotId: { in: ids } }] },
    ],
  };
}
export async function koalaTicketCommentWhere(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: Scope,
): Promise<Prisma.TicketCommentWhereInput> {
  const ids = await visibleIds(db, scope);
  return {
    ticket: await koalaTicketWhere(db, scope),
    OR: [{ authorBotId: null }, { authorBotId: { in: ids } }],
  };
}
export async function koalaTicketAssignee(
  db: PrismaClient,
  scope: { spaceId: string; userId: string },
  botId: string,
) {
  if ((await koalaAccessForBot(db, scope, botId)).level === "hidden") return false;
  return Boolean(
    await db.bot.findFirst({
      where: { id: botId, spaceId: scope.spaceId, archivedAt: null },
      select: { id: true },
    }),
  );
}
