import { isSecondfirePilot } from "@secondfire/core";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";

/**
 * A thread is Reserved when it is marked, or when a Reserved document is in it, quoted, or produced by one of its runs.
 * A saved side chat reads the chat it was opened from, so it is Reserved when that chat is.
 */
export function reservedThreadSql(threadId: Prisma.Sql): Prisma.Sql {
  if (!isSecondfirePilot()) return Prisma.sql`FALSE`;
  return Prisma.sql`(${ownReservedThreadSql(threadId)} OR ${reservedSideChatParentSql(threadId)})`;
}

/** The chat a saved side chat was opened from is Reserved. */
export function reservedSideChatParentSql(threadId: Prisma.Sql): Prisma.Sql {
  if (!isSecondfirePilot()) return Prisma.sql`FALSE`;
  return Prisma.sql`EXISTS (
    SELECT 1 FROM threads side_chat
    JOIN messages side_anchor ON side_anchor.id = side_chat."sideChatOfMessageId"
    WHERE side_chat.id = ${threadId}
      AND ${ownReservedThreadSql(Prisma.sql`side_anchor."threadId"`)}
  )`;
}

function ownReservedThreadSql(threadId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM secondfire_restricted_memory_threads WHERE thread_id = ${threadId}
    UNION ALL
    SELECT 1 FROM messages reserved_message
    JOIN artifacts reserved_artifact
      ON reserved_message.blocks @> jsonb_build_array(jsonb_build_object('artifactId', reserved_artifact.id))
    JOIN secondfire_document_levels reserved_level
      ON reserved_level.artifact_id = reserved_artifact.id AND reserved_level.level = 'riservato'
    WHERE reserved_message."threadId" = ${threadId}
    UNION ALL
    SELECT 1 FROM messages reserved_message
    JOIN messages quoted ON (
      quoted.id = reserved_message."replyToMessageId"
      OR (
        jsonb_typeof(reserved_message."replyQuotes") = 'array'
        AND reserved_message."replyQuotes" @> jsonb_build_array(jsonb_build_object('messageId', quoted.id))
      )
    )
    JOIN artifacts reserved_artifact
      ON quoted.blocks @> jsonb_build_array(jsonb_build_object('artifactId', reserved_artifact.id))
    JOIN secondfire_document_levels reserved_level
      ON reserved_level.artifact_id = reserved_artifact.id AND reserved_level.level = 'riservato'
    WHERE reserved_message."threadId" = ${threadId}
    UNION ALL
    SELECT 1 FROM runs reserved_run
    JOIN artifacts reserved_artifact ON reserved_artifact."runId" = reserved_run.id
    JOIN secondfire_document_levels reserved_level
      ON reserved_level.artifact_id = reserved_artifact.id AND reserved_level.level = 'riservato'
    WHERE reserved_run."threadId" = ${threadId}
  )`;
}

export function unrestrictedMemoryThreadSql(threadId: Prisma.Sql): Prisma.Sql {
  if (!isSecondfirePilot()) return Prisma.sql`TRUE`;
  return Prisma.sql`NOT (${reservedThreadSql(threadId)})`;
}

/** Cross-chat history stays with insiders. A missing membership is not an insider. */
export function insiderHistorySql(spaceId: Prisma.Sql, userId: Prisma.Sql): Prisma.Sql {
  if (!isSecondfirePilot()) return Prisma.sql`TRUE`;
  // The granted insider check reads the session actor. The passed user must be that actor.
  return Prisma.sql`public.secondfire_pilot_insider(${spaceId}) AND public.secondfire_pilot_actor_user() = ${userId}`;
}

export async function restrictedMemoryThreadIds(
  prisma: Pick<PrismaClient, "$queryRaw">,
  threadIds: string[],
) {
  if (!isSecondfirePilot() || !threadIds.length) return new Set<string>();
  // The same rule as the chat itself, so a side chat of a Reserved chat stays out of previews.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT candidate.id FROM unnest(${threadIds}::text[]) AS candidate(id)
    WHERE ${reservedThreadSql(Prisma.sql`candidate.id`)}
  `;
  return new Set(rows.map(({ id }) => id));
}

export async function redactRestrictedThreadPreviews<
  T extends { threadId: string; blocks: unknown },
>(prisma: Pick<PrismaClient, "$queryRaw">, rows: T[]) {
  const restricted = await restrictedMemoryThreadIds(prisma, [
    ...new Set(rows.map((row) => row.threadId)),
  ]);
  return rows.map((row) => (restricted.has(row.threadId) ? { ...row, blocks: [] } : row));
}
