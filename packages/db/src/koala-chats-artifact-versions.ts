import type { Prisma } from "./database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "./database/row-security.js";

/** The caller has already read this upload as its author; only compare its original destination. */
export async function koalaChatArtifactReplayMatches(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  artifactId: string,
  threadId: string,
  inTransaction = false,
) {
  const reason = "check the original chat of an already authorized upload retry";
  const read = () => db.$queryRaw<Array<{ matches: boolean }>>`
    SELECT COALESCE(r."threadId",
      (SELECT c."threadId" FROM koala_chats_artifacts c WHERE c."artifactId"=a.id ORDER BY c."createdAt",c."threadId" LIMIT 1),
      (SELECT t.id FROM threads t WHERE t."spaceId"=a."spaceId" AND
        CASE WHEN a."groupId" IS NOT NULL THEN t."groupId"=a."groupId" ELSE t."primaryBotId"=a."botId" END))=${threadId} AS matches
    FROM artifacts a LEFT JOIN runs r ON r.id=a."runId" WHERE a.id=${artifactId}`;
  const rows = inTransaction
    ? await runAsSystemInTransaction(db, reason, read)
    : await runAsSystem(reason, read);
  return rows[0]?.matches === true;
}

/**
 * Resolve provenance under the version-allocation lock. A later attachment to another chat
 * must not move a file's family; use its producing run or its first chat binding. Unbound
 * pre-chat files belong to the principal (or group) conversation, never a personal chat.
 * The ordinary artifact query still applies the caller's read policies to these candidates.
 */
export async function koalaChatArtifactVersionFilter(
  tx: Prisma.TransactionClient,
  input: {
    spaceId: string;
    botId: string;
    groupId?: string | null;
    name: string;
    chat: { threadId?: string; runId?: string };
  },
): Promise<Prisma.ArtifactWhereInput> {
  const rows = await runAsSystemInTransaction(
    tx,
    "resolve file-family provenance without changing the caller's artifact read permission",
    () => tx.$queryRaw<Array<{ id: string }>>`
      WITH destination AS (
        SELECT COALESCE(${input.chat.threadId ?? null},
          (SELECT r."threadId" FROM runs r WHERE r.id=${input.chat.runId ?? null} AND r."spaceId"=${input.spaceId}),
          (SELECT t.id FROM threads t WHERE t."spaceId"=${input.spaceId} AND
            CASE WHEN ${input.groupId ?? null}::text IS NOT NULL THEN t."groupId"=${input.groupId ?? null}
            ELSE t."primaryBotId"=${input.botId} END)) AS id
      )
      SELECT a.id FROM artifacts a LEFT JOIN runs r ON r.id=a."runId" CROSS JOIN destination d
      WHERE a."spaceId"=${input.spaceId}
        AND (${input.groupId ?? null}::text IS NOT NULL OR a."botId"=${input.botId})
        AND a."groupId" IS NOT DISTINCT FROM ${input.groupId ?? null}::text
        AND lower(a.name)=lower(${input.name})
        AND (a."runId" IS NULL OR r."threadId" IS NOT NULL)
        AND COALESCE(r."threadId",
          (SELECT c."threadId" FROM koala_chats_artifacts c WHERE c."artifactId"=a.id ORDER BY c."createdAt",c."threadId" LIMIT 1),
          (SELECT t.id FROM threads t WHERE t."spaceId"=a."spaceId" AND
            CASE WHEN a."groupId" IS NOT NULL THEN t."groupId"=a."groupId" ELSE t."primaryBotId"=a."botId" END))=d.id`,
  );
  return {
    id: { in: rows.map((row) => row.id) },
    // A group is one conversation even when different member bots publish its files.
    ...(input.groupId ? { botId: undefined } : {}),
  };
}
