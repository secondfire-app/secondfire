import { Prisma } from "./database/client.js";

/** Executor history uses the sender's complete conversations; oversight never starts work. */
export function koalaChatHistoryVisibility(
  scope: { spaceId: string; userId?: string },
  myChats: boolean,
) {
  const sender = scope.userId
    ? Prisma.sql`
    m."threadId" = ANY(ARRAY(SELECT thread_id FROM koala_chats_access_rows(${scope.userId}) WHERE full_history))`
    : Prisma.sql`true`;
  if (scope.userId && !myChats) return sender;
  return Prisma.sql`${sender} AND t.id NOT IN (
    SELECT c."threadId" FROM koala_chats c WHERE c."spaceId"=${scope.spaceId}
      AND NOT EXISTS (SELECT 1 FROM koala_chats_shares s WHERE s."threadId"=c."threadId" AND s.recipient='everyone'))`;
}
