import { AWAY_SUMMARY_TRIGGERS } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { Prisma } from "./database/client.js";

type SqlClient = Pick<PrismaClient, "$queryRaw">;
type PersonSpace = { userId: string; spaceId: string };
export type AwaySummaryCursor = { since: Date; acknowledged: boolean };
export type AwaySummaryCandidate = {
  id: string;
  status: string;
  eventAt: Date;
  messageId: string | null;
  hasMore: boolean;
};
export async function readAwaySummaryCursor(
  prisma: SqlClient,
  actor: PersonSpace,
  now: Date,
): Promise<AwaySummaryCursor> {
  const [row] = await prisma.$queryRaw<{ acknowledgedAt: Date }[]>(Prisma.sql`
    SELECT "acknowledgedAt" FROM koala_away_summary_reads
    WHERE "userId" = ${actor.userId} AND "spaceId" = ${actor.spaceId}`);
  return {
    since: row?.acknowledgedAt ?? new Date(now.getTime() - 7 * 24 * 60 * 60_000),
    acknowledged: Boolean(row),
  };
}

export async function acknowledgeAwaySummary(
  prisma: SqlClient,
  actor: PersonSpace,
  asOf: Date,
  now = new Date(),
): Promise<void> {
  const earliest = now.getTime() - 7 * 24 * 60 * 60_000;
  const acknowledgedAt = new Date(Math.min(Math.max(asOf.getTime(), earliest), now.getTime()));
  await prisma.$queryRaw(Prisma.sql`
    INSERT INTO koala_away_summary_reads ("userId", "spaceId", "acknowledgedAt")
    VALUES (${actor.userId}, ${actor.spaceId}, ${acknowledgedAt})
    ON CONFLICT ("userId", "spaceId") DO UPDATE
    SET "acknowledgedAt" = GREATEST(koala_away_summary_reads."acknowledgedAt", EXCLUDED."acknowledgedAt")`);
}

/** One indexed query, at most 200 runs, no per-row round trips or presence tracking. */
export async function readAwaySummaryCandidates(
  prisma: SqlClient,
  actor: PersonSpace,
  cursor: AwaySummaryCursor,
  now: Date,
): Promise<AwaySummaryCandidate[]> {
  const eventAt = Prisma.sql`(CASE WHEN r.status IN ('waiting_input','waiting_takeover') THEN r."updatedAt" ELSE r."completedAt" END)`;
  const joins = Prisma.sql`
    JOIN bots b ON b.id = r."botId"
    JOIN threads thread ON thread.id = r."threadId"
    LEFT JOIN chat_groups g ON g.id = thread."groupId"
    LEFT JOIN messages source ON source.id = r."sourceMessageId"`;
  // Koala: the person's own runs, in a live agent and group. What waits for their answer is
  // listed whoever started it; finished or failed work only when it came without them starting it.
  const scoped = Prisma.sql`
    r."spaceId" = ${actor.spaceId} AND r."userId" = ${actor.userId}
    AND b."archivedAt" IS NULL AND g."archivedAt" IS NULL
    AND ${eventAt} <= ${now}`;
  const eligible = Prisma.sql`
    ${scoped}
    AND r.trigger IN (${Prisma.join(AWAY_SUMMARY_TRIGGERS)})
    AND (r.trigger <> 'follow_up' OR source.role = 'bot')`;
  const absentAtOutcome = Prisma.sql`NOT EXISTS (
      SELECT 1 FROM messages authored JOIN threads t ON t.id = authored."threadId"
      WHERE authored.role = 'user' AND authored."authorUserId" = ${actor.userId}
        AND t."spaceId" = ${actor.spaceId}
        AND authored."createdAt" >= ${eventAt} - INTERVAL '15 minutes'
        AND authored."createdAt" <= ${eventAt}
    )`;
  // The extra ID detects overflow without loading a 201st run's content.
  // Pending work is independent of the cursor, including before the first acknowledgement.
  return prisma.$queryRaw<AwaySummaryCandidate[]>(Prisma.sql`
    WITH waiting AS MATERIALIZED (
      SELECT r.id, r.status, r."threadId", ${eventAt} AS "eventAt"
      FROM runs r ${joins}
      WHERE r.status IN ('waiting_input','waiting_takeover') AND ${scoped}
      ORDER BY ${eventAt} DESC, r.id DESC LIMIT 201
    ), recent AS MATERIALIZED (
      SELECT r.id, r.status, r."threadId", ${eventAt} AS "eventAt"
      FROM runs r ${joins}
      WHERE r.status IN ('completed','failed') AND ${eventAt} > ${cursor.since} AND ${eligible}
        AND r."completedAt" > ${cursor.since} AND r."completedAt" <= ${now}
        AND ${absentAtOutcome}
      ORDER BY ${eventAt} DESC, r.id DESC
      LIMIT GREATEST(0, 201 - (SELECT COUNT(*) FROM waiting))
    ), bounded AS MATERIALIZED (
      SELECT * FROM waiting UNION ALL SELECT * FROM recent
    )
    SELECT r.id, r.status, r."eventAt", reply.id AS "messageId",
      (SELECT COUNT(*) > 200 FROM bounded) AS "hasMore"
    FROM (
      SELECT * FROM bounded
      ORDER BY (status IN ('waiting_input','waiting_takeover')) DESC, "eventAt" DESC, id DESC
      LIMIT 200
    ) r
    LEFT JOIN LATERAL (
      SELECT m.id FROM messages m
      WHERE m."runId" = r.id AND m."threadId" = r."threadId" AND m.role = 'bot'
      ORDER BY m.seq DESC LIMIT 1
    ) reply ON true
    ORDER BY (r.status IN ('waiting_input','waiting_takeover')) DESC, r."eventAt" DESC, r.id DESC`);
}
