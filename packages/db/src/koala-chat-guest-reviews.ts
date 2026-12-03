import type { Prisma, PrismaClient } from "./database/client.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaAccessScope } from "./koala-access.js";

type Tx = Prisma.TransactionClient;

export const guestReviewNotices = (prisma: PrismaClient, tx: Tx, scope: KoalaAccessScope) =>
  tx.$queryRaw<
    {
      threadId: string;
      userId: string;
      name: string;
      title: string;
      group: boolean;
      createdAt: Date;
    }[]
  >`
    SELECT r."threadId",r."userId",u.name,COALESCE(g.name,c.title,'') AS title,
      g.id IS NOT NULL AS "group",t."createdAt"
    FROM koala_chat_guest_reviews r JOIN threads t ON t.id=r."threadId" AND t."spaceId"=r."spaceId"
    JOIN "user" u ON u.id=r."userId"
    LEFT JOIN koala_chats c ON c."threadId"=t.id
    LEFT JOIN chat_groups g ON g.id=t."groupId"
    WHERE r."spaceId"=${scope.spaceId} AND r."openerId"=${scope.userId}
      AND COALESCE(c."ownerUserId",g."userId")=${scope.userId}
      AND r."suspendedAt" IS NOT NULL AND r."confirmedAt" IS NULL AND c."deletedAt" IS NULL AND g."archivedAt" IS NULL
      AND NOT koala_levels_internal_member(r."spaceId",r."userId")
      AND (koala_can_see_group(g.id,${scope.userId}) OR EXISTS (
        SELECT 1 FROM koala_chats_access_rows(${scope.userId}) a WHERE a.thread_id=t.id AND a.writable))
    ORDER BY r."suspendedAt",r."threadId",r."userId"`.then((rows) =>
    Promise.all(
      rows.map(async (row) => ({
        threadId: row.threadId,
        userId: row.userId,
        name: row.name,
        createdAt: row.createdAt.toISOString(),
        title: row.group
          ? row.title
          : await koalaText(prisma, "koala_chats", row.threadId, scope.spaceId).open(
              "title",
              row.title,
            ),
      })),
    ),
  );
export const confirmGuestInvitations = (
  tx: Tx,
  scope: KoalaAccessScope,
  threadId: string,
  userIds: string[],
) =>
  tx.$executeRaw`WITH confirmed AS (
    UPDATE koala_chat_guest_reviews SET "confirmedAt"=clock_timestamp()
    WHERE "spaceId"=${scope.spaceId} AND "openerId"=${scope.userId} AND "threadId"=${threadId}
      AND "userId"=ANY(${userIds}::text[]) AND basis<>'named' AND "confirmedAt" IS NULL RETURNING *)
    INSERT INTO audit_events (id,"organizationId","spaceId","actorType","actorId",action,"targetType","targetId",outcome,"threadId",metadata)
    SELECT gen_random_uuid()::text,sp."organizationId",r."spaceId",'user',${scope.userId},'chat.guest_reinvited','chat',
      r."threadId",'success',r."threadId",jsonb_build_object('guestId',r."userId") FROM confirmed r
      JOIN spaces sp ON sp.id=r."spaceId" WHERE r."suspendedAt" IS NOT NULL`;

export async function lockGuestReview(
  tx: Tx,
  scope: KoalaAccessScope,
  input: { threadId: string; userId: string },
) {
  // Match the sharing editor's lock order. A notice confers no authority by itself.
  await tx.$queryRaw`SELECT id FROM threads WHERE id=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
  await tx.$queryRaw`SELECT "threadId" FROM koala_chats WHERE "threadId"=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
  const [row] = await tx.$queryRaw<
    { kind: string | null; groupId: string | null; confirmedAt: Date | null }[]
  >`
  SELECT c.kind,t."groupId",r."confirmedAt" FROM koala_chat_guest_reviews r
  JOIN threads t ON t.id=r."threadId" AND t."spaceId"=r."spaceId"
  LEFT JOIN koala_chats c ON c."threadId"=t.id LEFT JOIN chat_groups g ON g.id=t."groupId"
  WHERE r."spaceId"=${scope.spaceId} AND r."openerId"=${scope.userId} AND r."threadId"=${input.threadId}
    AND r."userId"=${input.userId} AND r."suspendedAt" IS NOT NULL AND COALESCE(c."ownerUserId",g."userId")=${scope.userId}
    AND c."deletedAt" IS NULL AND g."archivedAt" IS NULL AND NOT koala_levels_internal_member(r."spaceId",r."userId")
    AND (koala_can_see_group(g.id,${scope.userId}) OR EXISTS (
      SELECT 1 FROM koala_chats_access_rows(${scope.userId}) a WHERE a.thread_id=t.id AND a.writable))
    FOR UPDATE OF r`;
  return row;
}
