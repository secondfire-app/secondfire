import type { PrismaClient } from "@secondfire/db";
import { Prisma, reservedThreadSql } from "@secondfire/db";
import { pilotEnabled } from "@secondfire/secondfire/runtime";

/** Whether a queued reply comes from a Reserved chat, by the same rule as export and Pages. */
export async function protectedOutboundSource(prisma: PrismaClient, messageId: string | null) {
  if (!pilotEnabled() || !messageId) return false;
  const [source] = await prisma.$queryRaw<{ restricted: boolean }[]>`
    SELECT ${reservedThreadSql(Prisma.sql`m."threadId"`)} AS restricted
    FROM messages m WHERE m.id = ${messageId}
  `;
  // Queued rows retain their text even if the source message has since been deleted.
  return source?.restricted ?? true;
}
