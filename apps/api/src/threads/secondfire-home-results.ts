import type { Actor, HomeResult, HomeResults, HomeResultsQuery } from "@secondfire/contracts";
import { GROUP_MEMBER_MIN } from "@secondfire/contracts";
import {
  APP_CONNECTION_FOLLOW_UP_NONCE_PREFIX,
  isDeliveryMessage,
  isPeerReceiptBlocks,
  isSecondfirePilot,
  plainTextFromMarkdown,
  truncatePlainText,
  wallClock,
  zonedDateTime,
} from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { isOwnerRole, Prisma, readMessageBlocks, restrictedMemoryThreadIds } from "@secondfire/db";
import type { RouterContext } from "../routes/context.js";
import { activityChatSql } from "./secondfire-home-activity.js";
import { canReadThreadBlocks } from "./thread-message-pages.js";

export function homeResultsRoute({ authed, deps }: RouterContext) {
  return authed.runs.homeResults.handler(({ context: { actor }, input }) =>
    readHomeResults(deps.prisma, actor, input),
  );
}

const pageSize = 50;

// Older, already unlinked timers have no reliable audience. Never infer one from the run owner.
const automated = Prisma.sql`(r."routineId" IS NOT NULL OR r."homeRoutineAudience" IS NOT NULL)`;

// Generate civil dates first, then resolve each midnight independently. Local days can be 23 or 25 hours.
function weeks(now: Date, zone: string) {
  const day = wallClock(now, zone).slice(0, 10);
  const date = new Date(day);
  const today = 7 + ((date.getUTCDay() + 6) % 7);
  const starts = Array.from({ length: today + 2 }, (_, i) => {
    const value = new Date(date);
    value.setUTCDate(value.getUTCDate() + i - today);
    return zonedDateTime(value.toISOString().slice(0, 10), zone)!;
  });
  return { day, today, starts };
}

// The public activity read applies the same bot and chat visibility. Check membership again for
// group chats, and match routineActorVisibleWhere before including a routine in either number.
function completed(actor: Actor, owner: boolean, now: Date) {
  return Prisma.sql`
    FROM runs r
    JOIN bots b ON b.id = r."botId" AND b."spaceId" = r."spaceId"
    JOIN threads t ON t.id = r."threadId" AND t."spaceId" = r."spaceId"
    WHERE ${activityChatSql(actor, owner)}
      AND (t."memberUserId" IS NULL OR t."memberUserId" = ${actor.userId})
      AND (t."botId" = b.id OR t."memberBotId" = b.id OR EXISTS (
        SELECT 1 FROM external_conversations ec
        WHERE ec.id = t."externalConversationId" AND ec."spaceId" = t."spaceId" AND ec."botId" = b.id
      ) OR EXISTS (
        SELECT 1 FROM chat_groups g
        WHERE g.id = t."groupId" AND g."spaceId" = t."spaceId" AND g."archivedAt" IS NULL
          AND (SELECT count(*) FROM chat_group_members gm JOIN bots active ON active.id = gm."botId"
            WHERE gm."groupId" = g.id AND active."archivedAt" IS NULL) >= ${GROUP_MEMBER_MIN}
      ))
      AND r.status = 'completed' AND r."completedAt" <= ${now}
      AND r."delegatedFromRunId" IS NULL
      AND (NOT r."groupReplyOptional" OR EXISTS (
        SELECT 1 FROM messages m WHERE m."threadId" = t.id AND m."runId" = r.id AND m.role = 'bot'
      ))
      AND (
        r.trigger IN ('user','skill','reaction','messaging','webhook')
        OR (r.trigger = 'follow_up' AND NOT starts_with(COALESCE(r."clientNonce",''),${APP_CONNECTION_FOLLOW_UP_NONCE_PREFIX})
          AND EXISTS (
            SELECT 1 FROM messages src
            WHERE src.id = r."sourceMessageId" AND src."threadId" = t.id AND src.role = 'user'
          ))
        OR (r.trigger = 'routine' AND ${automated})
      )
      AND ((r."routineId" IS NULL AND (
        r."homeRoutineAudience" IS NULL OR cardinality(r."homeRoutineAudience") = 0
        OR ${actor.userId} = ANY(r."homeRoutineAudience")
      )) OR EXISTS (
        SELECT 1 FROM routines a
        WHERE a.id = r."routineId" AND a."spaceId" = r."spaceId" AND a."botId" = r."botId"
          AND (a."memberUserId" = ${actor.userId} OR (a."memberUserId" IS NULL AND (
            b."conversationMode" = 'shared' OR a."userId" = ${actor.userId} OR EXISTS (
              SELECT 1 FROM threads base WHERE base.id = a."threadId" AND base."groupId" IS NOT NULL
            )
          )))
      ))
      AND (r."retryOfRunId" IS NULL OR EXISTS (
        SELECT 1 FROM runs failed
        WHERE failed.id = r."retryOfRunId" AND failed.status = 'failed'
          AND failed."spaceId" = r."spaceId" AND failed."botId" = r."botId"
          AND failed."threadId" = r."threadId" AND failed."userId" = r."userId"
      ))`;
}

type TotalsReader = Pick<Prisma.TransactionClient, "$queryRaw">;

async function totals(
  tx: TotalsReader,
  scope: Prisma.Sql,
  { starts, today }: ReturnType<typeof weeks>,
) {
  const dates = starts
    .slice(0, -1)
    .map((from, i) => Prisma.sql`(${i}::int, ${from}::timestamp, ${starts[i + 1]}::timestamp)`);
  const rows = await tx.$queryRaw<{ slot: number; done: number; automated: number }[]>`
    SELECT d.slot, count(DISTINCT r."taskId")::int AS done,
      (count(DISTINCT r."taskId") FILTER (WHERE r.automated))::int AS automated
    FROM (VALUES ${Prisma.join(dates)}) AS d(slot,lo,hi)
    JOIN (
      SELECT r."taskId",${automated} AS automated,r."completedAt" ${scope}
       AND r."completedAt" >= ${starts[0]} AND r."completedAt" < ${starts.at(-1)}
       AND (r."completedAt" >= ${starts[today]} OR ${automated})
    ) r ON r."completedAt" >= d.lo AND r."completedAt" < d.hi
    GROUP BY d.slot`;
  const automations: number[] = Array(14).fill(0);
  for (const row of rows) automations[row.slot] = row.automated;
  return { today: rows.find((row) => row.slot === today)?.done ?? 0, automations };
}

export async function countHomeResults(
  tx: TotalsReader,
  actor: Actor,
  owner: boolean,
  now: Date,
  timezone: string,
) {
  const range = weeks(now, timezone);
  return totals(tx, completed(actor, owner, now), range);
}

type Match = Pick<HomeResult, "runId" | "botId" | "threadId" | "groupId"> & {
  startedAt: Date | null;
  completedAt: Date;
  routineId: string | null;
  automated: boolean;
  external: boolean;
  sourceId: string | null;
  replyId: string | null;
};

// Never use the chat's current preview as an older job's result. The source must have been visible
// to this viewer. A silent run can still open its chat, with just the bot's name and time.
async function describe(
  tx: Prisma.TransactionClient,
  actor: Actor,
  rows: Match[],
): Promise<HomeResult[]> {
  const hidden = await restrictedMemoryThreadIds(tx, [...new Set(rows.map((r) => r.threadId))]);
  const readable = rows.filter((r) => !hidden.has(r.threadId));
  const ids = readable.flatMap((r) => [r.replyId, r.sourceId]).filter((id): id is string => !!id);
  const messages = ids.length
    ? await tx.message.findMany({
        where: { id: { in: ids } },
        select: { id: true, threadId: true, role: true, blocks: true },
      })
    : [];
  const byId = new Map(
    messages.flatMap((message) => {
      const { blocks, intact } = readMessageBlocks(message);
      if (
        !intact ||
        isDeliveryMessage(blocks) ||
        isPeerReceiptBlocks(blocks) ||
        !canReadThreadBlocks(blocks, actor.userId)
      )
        return [];
      return [[message.id, { ...message, blocks }] as const];
    }),
  );
  const routineIds = readable.flatMap((r) => (r.routineId ? [r.routineId] : []));
  const names = routineIds.length
    ? await tx.routine.findMany({
        where: { id: { in: routineIds } },
        select: { id: true, name: true },
      })
    : [];
  const byRoutine = new Map(names.map((row) => [row.id, row.name]));
  return rows.map(({ sourceId, replyId, routineId, external, startedAt, completedAt, ...row }) => {
    const source = sourceId ? byId.get(sourceId) : undefined;
    const visible = !hidden.has(row.threadId);
    const request =
      visible && source?.threadId === row.threadId && source.role === "user" ? source : undefined;
    const reply = visible && replyId ? byId.get(replyId) : undefined;
    const label = row.automated
      ? routineId && visible
        ? byRoutine.get(routineId)
        : undefined
      : request &&
        (
          request.blocks.find((block) => block.kind === "channel_message") ??
          request.blocks.find((block) => block.kind === "text")
        )?.text;
    return {
      ...row,
      // Like recent activity, a linked conversation opens its bot. Its messages live elsewhere.
      messageId: external ? undefined : (reply?.id ?? request?.id),
      label:
        typeof label === "string" && label
          ? truncatePlainText(plainTextFromMarkdown(label).replace(/\s+/g, " ").trim(), 120)
          : "",
      startedAt: startedAt && startedAt <= completedAt ? startedAt.toISOString() : undefined,
      completedAt: completedAt.toISOString(),
    };
  });
}

export async function readHomeResults(
  db: PrismaClient,
  actor: Actor,
  input: HomeResultsQuery,
  now = new Date(),
): Promise<HomeResults | null> {
  if (!isSecondfirePilot()) return null;
  const range = weeks(now, input.timezone);
  const { before, automations } = input;
  const from = automations ? (automations === "lastWeek" ? 0 : 7) : range.today;
  const until = automations === "lastWeek" ? 7 : range.today + 1;
  return db.$transaction(
    async (tx) => {
      const member = await tx.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
        select: { role: true },
      });
      if (!member) return null;
      const scope = completed(actor, isOwnerRole(member.role), now);
      const counts = before || automations ? undefined : await totals(tx, scope, range);
      const rows = await tx.$queryRaw<Match[]>`
      SELECT r.id AS "runId",r."botId",r."threadId",t."groupId",r."startedAt",r."completedAt",r."routineId",r."sourceMessageId" AS "sourceId",
        ${automated} AS automated, (t."externalConversationId" IS NOT NULL) AS external,
        (SELECT m.id FROM messages m WHERE m."threadId" = t.id AND m."runId" = r.id AND m.role = 'bot' ORDER BY m.seq DESC LIMIT 1) AS "replyId"
      ${scope}
        AND r."completedAt" >= ${range.starts[from]} AND r."completedAt" < ${range.starts[until]}
        ${automations ? Prisma.sql`AND ${automated}` : Prisma.empty}
        ${before ? Prisma.sql`AND (r."completedAt",r.id) < (${new Date(before.completedAt)},${before.runId})` : Prisma.empty}
      ORDER BY r."completedAt" DESC, r.id DESC
      LIMIT ${pageSize + 1}`;
      const items = await describe(tx, actor, rows.slice(0, pageSize));
      const last = items.at(-1);
      return {
        day: range.day,
        totals: counts,
        items,
        before:
          rows.length > pageSize && last
            ? { completedAt: last.completedAt, runId: last.runId }
            : undefined,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
