import { randomUUID } from "node:crypto";
import { redactSecrets } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { storedMessageBlocks, tryRecordAuditEvent } from "@secondfire/db";
import { roomMessages } from "../chat/rooms.js";
import type { PilotActor } from "../data-levels.js";
import { found } from "../permission-error.js";
import type { JohnnyChat } from "./cases.js";
import { johnnyReviewer } from "./protocol.js";

export async function recordJohnnyRoomFailure(prisma: PrismaClient, actor: PilotActor, id: string) {
  await prisma.$executeRaw`
    UPDATE secondfire_pilot_chat_answer_requests a SET johnny_failed_at = statement_timestamp()
    WHERE a.id = ${id}::uuid AND a.user_id = ${actor.userId} AND EXISTS (
      SELECT 1 FROM secondfire_johnny_followed f JOIN secondfire_johnny_settings s ON s.space_id = f.space_id
      WHERE f.room_id = a.chat_id AND s.review_enabled
    )
  `;
}

export async function requestReview(
  db: Pick<PrismaClient, "$queryRaw">,
  actor: PilotActor,
  source: "button" | "mention",
) {
  const [row] = await db.$queryRaw<{ id: string }[]>`
    UPDATE secondfire_johnny_settings SET check_id = ${randomUUID()}::uuid, check_source = ${source},
      check_state = 'running', requested_at = statement_timestamp()
    WHERE space_id = ${actor.spaceId} AND review_enabled AND secondfire_pilot_manages(space_id)
      AND (requested_at IS NULL OR requested_at < statement_timestamp() - interval '15 minutes')
    RETURNING check_id AS id
  `;
  return row?.id;
}

export async function reviewSetting(prisma: PrismaClient, actor: PilotActor) {
  const [row] = await prisma.$queryRaw<{ enabled: boolean; canManage: boolean }[]>`
    SELECT COALESCE(s.review_enabled, false) AS enabled, secondfire_pilot_manages(${actor.spaceId}) AS "canManage"
    FROM (SELECT ${actor.spaceId}::text AS id) active
    LEFT JOIN secondfire_johnny_settings s ON s.space_id = active.id
  `;
  return { ...row, reviewerConfigured: Boolean(johnnyReviewer()) };
}

export async function requireReviewer(prisma: PrismaClient, actor: PilotActor) {
  const setting = await reviewSetting(prisma, actor);
  if (!setting.enabled || actor.userId !== johnnyReviewer()) found(undefined);
}

async function audit(actor: PilotActor, action: string, id?: string) {
  const recorded = await tryRecordAuditEvent({
    action,
    actor: { type: "user", id: actor.userId },
    spaceId: actor.spaceId,
    target: id ? { type: "chat", id } : undefined,
    outcome: "success",
  });
  if (!recorded) throw new Error("Johnny review audit could not be recorded");
}

export async function reviewDay(
  prisma: PrismaClient,
  actor: PilotActor,
  hours: number,
  checkId?: string,
) {
  const to = new Date();
  const from = new Date(+to - hours * 3_600_000);
  const runs = await prisma.$queryRaw<{ id: string; threadId: string; name: string; at: Date }[]>`
    SELECT f.id, f.chat_id AS "threadId", f.name, f.at FROM secondfire_johnny_review_failures f
    WHERE f.space_id = ${actor.spaceId} AND f.at BETWEEN ${from} AND ${to} AND NOT EXISTS (
        SELECT 1 FROM secondfire_johnny_review_receipts d WHERE d.space_id = f.space_id AND d.signal_id = f.id
      )
    ORDER BY f.at DESC, f.id LIMIT 200
  `;
  const byChat = new Map<string, typeof runs>();
  for (const run of runs) {
    const group = byChat.get(run.threadId);
    if (group) group.push(run);
    else byChat.set(run.threadId, [run]);
  }
  const chats = [...byChat].map(([threadId, group]) => ({
    threadId,
    label: group[0]!.name,
    chatLink: null,
    summary: "Turni falliti",
    moreTurns: 0,
    turns: group.map(({ id, at }) => ({
      id,
      turnKey: id,
      runId: id,
      at: at.toISOString(),
      signals: ["failed"],
      lines: ["Turno fallito"],
    })),
  }));
  await requireReviewer(prisma, actor);
  await audit(actor, "secondfire.johnny.review");
  await Promise.all(
    chats.map(({ threadId }) => audit(actor, "secondfire.johnny.read_chat", threadId)),
  );
  return {
    checkId: checkId ?? randomUUID(),
    from: from.toISOString(),
    to: to.toISOString(),
    chats,
    ids: runs.map(({ id }) => id),
    lines: chats.length
      ? chats.map(
          ({ label, threadId, turns }) => `${label} · ${threadId} · turni falliti: ${turns.length}`,
        )
      : ["Nessun turno fallito nelle chat seguite."],
  };
}

export async function markReview(
  prisma: Pick<PrismaClient, "$executeRaw">,
  actor: PilotActor,
  ids: string[],
) {
  return prisma.$executeRaw`
    INSERT INTO secondfire_johnny_review_receipts (space_id, signal_id)
    SELECT f.space_id, f.id FROM secondfire_johnny_review_failures f
    WHERE f.space_id = ${actor.spaceId} AND f.id = ANY(${ids}::text[])
    ON CONFLICT DO NOTHING
  `;
}

export async function followedTarget(
  prisma: Pick<PrismaClient, "$queryRaw">,
  actor: PilotActor,
  id: string,
) {
  const [target] = await prisma.$queryRaw<JohnnyChat[]>`
    SELECT COALESCE(f.room_id::text, f.thread_id) AS id,
      CASE WHEN f.room_id IS NULL THEN 'native' ELSE 'room' END AS kind
    FROM secondfire_johnny_followed f LEFT JOIN threads t ON t.id = f.thread_id
    LEFT JOIN chat_groups g ON g.id = t."groupId"
    LEFT JOIN secondfire_pilot_chats c ON c.id = f.room_id
    WHERE f.space_id = ${actor.spaceId} AND
      (f.room_id::text = ${id} OR f.thread_id = ${id} OR t."groupId" = ${id})
      AND (
        (c.space_id = f.space_id AND NOT c.practice AND c.project_id IS NULL AND (f.table_room OR
          (f.reader_id = ${actor.userId} AND EXISTS (
            SELECT 1 FROM secondfire_pilot_chat_people p WHERE p.chat_id = c.id AND p.user_id = f.reader_id
          ))))
        OR (t."spaceId" = f.space_id AND t."externalConversationId" IS NULL AND g.id IS NOT NULL AND g."archivedAt" IS NULL)
      )
  `;
  return found(target);
}

async function reviewTarget(prisma: PrismaClient, actor: PilotActor, id: string) {
  const [target] = await prisma.$queryRaw<
    (JohnnyChat & { name: string; type: "group" | "direct" })[]
  >`
    SELECT c.id::text AS id, 'room' AS kind, c.name, 'group' AS type
    FROM secondfire_pilot_chats c
    WHERE c.space_id = ${actor.spaceId} AND c.id::text = ${id} AND NOT c.practice AND c.project_id IS NULL
    UNION ALL
    SELECT t.id, 'native', COALESCE(g.name, b.name), CASE WHEN g.id IS NULL THEN 'direct' ELSE 'group' END
    FROM threads t
    LEFT JOIN chat_groups g ON g.id = t."groupId" AND g."spaceId" = t."spaceId" AND g."archivedAt" IS NULL
    LEFT JOIN bots b ON b.id = t."botId" AND b."spaceId" = t."spaceId" AND b."archivedAt" IS NULL
    WHERE t."spaceId" = ${actor.spaceId} AND t."externalConversationId" IS NULL
      AND (t.id = ${id} OR g.id = ${id}) AND (g.id IS NOT NULL OR b.id IS NOT NULL)
  `;
  return found(target);
}

export async function readReviewChat(
  prisma: PrismaClient,
  actor: PilotActor,
  id: string,
  last: number,
) {
  await requireReviewer(prisma, actor);
  const target = await reviewTarget(prisma, actor, id);
  const rows =
    target.kind === "room"
      ? (
          await roomMessages(
            prisma,
            { ...actor, name: "Johnny" },
            target.id,
            last,
            undefined,
            new Date(0),
          )
        ).map((m, seq) => ({
          seq,
          at: m.createdAt,
          role: m.botId ? "bot" : "user",
          who: m.author,
          text: m.body,
          runId: null,
          runStatus: null,
        }))
      : (
          await prisma.message.findMany({
            where: { threadId: target.id, thread: { spaceId: actor.spaceId } },
            orderBy: { seq: "desc" },
            take: last,
            select: { id: true, seq: true, role: true, blocks: true, createdAt: true, runId: true },
          })
        )
          .reverse()
          .flatMap((m) => {
            const blocks = storedMessageBlocks(m);
            if (blocks.some(({ kind }) => kind === "file" || kind === "image")) return [];
            return [
              {
                seq: m.seq,
                at: m.createdAt,
                role: m.role,
                who: m.role === "user" ? "Persona" : "Agente",
                text: blocks
                  .flatMap((block) => (block.kind === "text" ? [block.text] : []))
                  .join("\n"),
                runId: m.runId,
                runStatus: null,
              },
            ];
          });
  // Recheck eligibility and the switch before returning decoded text.
  await reviewTarget(prisma, actor, target.id);
  await requireReviewer(prisma, actor);
  await audit(actor, "secondfire.johnny.read_chat", target.id);
  return {
    chat: { threadId: target.id, kind: target.type, label: target.name, chatLink: null },
    messages: rows.map((row) => ({
      ...row,
      at: row.at.toISOString(),
      text: redactSecrets(row.text, []),
      runError: null,
      steps: [],
    })),
  };
}
