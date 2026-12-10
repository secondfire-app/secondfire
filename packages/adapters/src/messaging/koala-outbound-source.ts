import type { PrismaClient } from "@rakazo/db";
import { pilotEnabled } from "@rakazo/koala-pilot/runtime";

export async function protectedOutboundSource(prisma: PrismaClient, messageId: string | null) {
  if (!pilotEnabled() || !messageId) return false;
  const [source] = await prisma.$queryRaw<{ restricted: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM koala_restricted_memory_threads WHERE thread_id = m."threadId"
    ) AS restricted
    FROM messages m WHERE m.id = ${messageId}
  `;
  // Queued rows retain their text even if the source message has since been deleted.
  return source?.restricted ?? true;
}
