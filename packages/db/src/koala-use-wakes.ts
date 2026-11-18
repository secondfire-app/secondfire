import type { Prisma } from "./database/client.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";

/** Inherit a request, never the creator's identity alone. Clearing its message revokes the link.
 * Privacy provenance stays separate from the message to which the new run replies. */
export async function koalaUseRecordWakeSource(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  wakeRunId: string,
  target: { spaceId: string; userId: string; botId: string; threadId: string },
  source: { runId: string } | { operationKey: string } | { messageId: string },
) {
  const runId = "runId" in source ? source.runId : null;
  const operationKey = "operationKey" in source ? source.operationKey : null;
  const messageId = "messageId" in source ? source.messageId : null;
  await koalaUseMetadata(
    db,
    () => db.$queryRaw`
    INSERT INTO koala_use_wake_origins ("runId","spaceId","botId","threadId","sourceMessageId")
    SELECT wake.id,wake."spaceId",wake."botId",wake."threadId",m.id
    FROM runs wake JOIN messages m ON m."threadId"=wake."threadId"
      AND m.role='user' AND m."authorUserId"=wake."userId"
    WHERE wake.id=${wakeRunId} AND wake."spaceId"=${target.spaceId} AND wake."userId"=${target.userId}
      AND wake."botId"=${target.botId} AND wake."threadId"=${target.threadId}
      AND wake.trigger IN ('call_end','media','purchase','cloud_agent')
      AND (m.id=${messageId} OR EXISTS (
        SELECT 1 FROM runs parent LEFT JOIN koala_use_wake_origins inherited ON inherited."runId"=parent.id
        WHERE parent."spaceId"=wake."spaceId" AND parent."userId"=wake."userId"
          AND parent."botId"=wake."botId" AND parent."threadId"=wake."threadId"
          AND parent.trigger IN ('user','resume','reaction','follow_up','media','purchase','cloud_agent','call_end','skill')
          AND (parent.id=${runId} OR EXISTS (SELECT 1 FROM external_effects e
            WHERE e."runId"=parent.id AND e."idempotencyKey"=${operationKey}))
          AND m.id=CASE WHEN parent.trigger IN ('call_end','media','purchase','cloud_agent')
            THEN inherited."sourceMessageId" ELSE parent."sourceMessageId" END
      ))
    ORDER BY m.seq,m.id LIMIT 1
    ON CONFLICT ("runId") DO NOTHING`,
  );
}
