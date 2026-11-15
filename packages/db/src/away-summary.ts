import { RUN_TRIGGERS } from "@rakazo/contracts";
import {
  BACKGROUND_HELPER_TRIGGER,
  BACKGROUND_RUN_TRIGGERS,
  HELPER_RESULT_TRIGGER,
  isOwnerStartedRun,
} from "@rakazo/core";
import type { PrismaClient } from "./client.js";
import { Prisma } from "./client.js";

type SqlClient = Pick<PrismaClient, "$queryRaw">;
type PersonSpace = { userId: string; spaceId: string };
export type AwaySummaryCursor = { since: Date; acknowledged: boolean };
export type AwaySummaryCandidate = {
  id: string;
  status: string;
  eventAt: Date;
  messageId: string | null;
};
const HIDDEN_TRIGGERS = [
  ...BACKGROUND_RUN_TRIGGERS,
  BACKGROUND_HELPER_TRIGGER,
  HELPER_RESULT_TRIGGER,
];
// Reuse the approval boundary: follow_up depends on its source message, checked below.
const OWNER_TRIGGERS = RUN_TRIGGERS.filter((trigger) => isOwnerStartedRun(trigger, false));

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
  now: Date,
): Promise<void> {
  await prisma.$queryRaw(Prisma.sql`
    INSERT INTO koala_away_summary_reads ("userId", "spaceId", "acknowledgedAt")
    VALUES (${actor.userId}, ${actor.spaceId}, ${now})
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
  return prisma.$queryRaw<AwaySummaryCandidate[]>(Prisma.sql`
    SELECT r.id, r.status, ${eventAt} AS "eventAt", reply.id AS "messageId"
    FROM runs r
    JOIN bots b ON b.id = r."botId"
    LEFT JOIN messages source ON source.id = r."sourceMessageId"
    LEFT JOIN LATERAL (
      SELECT m.id FROM messages m
      WHERE m."runId" = r.id AND m."threadId" = r."threadId" AND m.role = 'bot'
      ORDER BY m.seq DESC LIMIT 1
    ) reply ON true
    WHERE r."spaceId" = ${actor.spaceId} AND r."userId" = ${actor.userId}
      AND b."archivedAt" IS NULL
      AND r.status IN ('completed','failed','waiting_input','waiting_takeover')
      AND r.trigger NOT IN (${Prisma.join([...HIDDEN_TRIGGERS, ...OWNER_TRIGGERS])})
      AND NOT (r.trigger = 'follow_up' AND COALESCE(source.role = 'user', false))
      AND ${eventAt} <= ${now}
      AND (${eventAt} > ${cursor.since} OR (${cursor.acknowledged} AND r.status IN ('waiting_input','waiting_takeover')))
      AND NOT EXISTS (
        SELECT 1 FROM messages authored JOIN threads t ON t.id = authored."threadId"
        WHERE authored.role = 'user' AND authored."authorUserId" = ${actor.userId}
          AND t."spaceId" = ${actor.spaceId}
          AND authored."createdAt" >= ${eventAt} - INTERVAL '15 minutes'
          AND authored."createdAt" <= ${eventAt}
      )
    ORDER BY (r.status IN ('waiting_input','waiting_takeover')) DESC, ${eventAt} DESC, r.id DESC
    LIMIT 200`);
}
