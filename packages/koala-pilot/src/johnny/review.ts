import { randomUUID } from "node:crypto";
import { redactSecrets } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { recordAuditEvent, storedMessageBlocks } from "@rakazo/db";
import { found } from "../chat/http.js";
import { roomMessages } from "../chat/rooms.js";
import type { PilotActor } from "../data-levels.js";
import type { JohnnyChat } from "./cases.js";
import { followState } from "./cases.js";
import { johnnyReviewer } from "./protocol.js";

export async function recordJohnnyRoomFailure(prisma: PrismaClient, actor: PilotActor, id: string) {
  await prisma.$executeRaw`
    UPDATE koala_pilot_chat_answer_requests a SET johnny_failed_at = statement_timestamp()
    WHERE a.id = ${id}::uuid AND a.user_id = ${actor.userId} AND EXISTS (
      SELECT 1 FROM koala_johnny_followed f JOIN koala_johnny_settings s ON s.space_id = f.space_id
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
    UPDATE koala_johnny_settings SET check_id = ${randomUUID()}::uuid, check_source = ${source},
      check_state = 'running', requested_at = statement_timestamp()
    WHERE space_id = ${actor.spaceId} AND review_enabled AND koala_pilot_manages(space_id)
      AND (requested_at IS NULL OR requested_at < statement_timestamp() - interval '15 minutes')
    RETURNING check_id AS id
  `;
  return row?.id;
}

export async function reviewSetting(prisma: PrismaClient, actor: PilotActor) {
  const [row] = await prisma.$queryRaw<{ enabled: boolean; canManage: boolean }[]>`
    SELECT COALESCE(s.review_enabled, false) AS enabled, koala_pilot_manages(${actor.spaceId}) AS "canManage"
    FROM (SELECT ${actor.spaceId}::text AS id) active
    LEFT JOIN koala_johnny_settings s ON s.space_id = active.id
  `;
  return { ...row, reviewerConfigured: Boolean(johnnyReviewer()) };
}

export async function requireReviewer(prisma: PrismaClient, actor: PilotActor) {
  const setting = await reviewSetting(prisma, actor);
  if (!setting.enabled || actor.userId !== johnnyReviewer()) found(undefined);
}

function audit(actor: PilotActor, action: string, id?: string) {
  return recordAuditEvent({
    action,
    actor: { type: "user", id: actor.userId },
    spaceId: actor.spaceId,
    target: id ? { type: "chat", id } : undefined,
    outcome: "success",
  });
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
    SELECT f.id, f.chat_id AS "threadId", f.name, f.at FROM koala_johnny_review_failures f
    WHERE f.space_id = ${actor.spaceId} AND f.at BETWEEN ${from} AND ${to} AND NOT EXISTS (
        SELECT 1 FROM koala_johnny_review_receipts d WHERE d.space_id = f.space_id AND d.signal_id = f.id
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
  await audit(actor, "koala.johnny.review");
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
    INSERT INTO koala_johnny_review_receipts (space_id, signal_id)
    SELECT f.space_id, f.id FROM koala_johnny_review_failures f
    WHERE f.space_id = ${actor.spaceId} AND f.id = ANY(${ids}::text[])
    ON CONFLICT DO NOTHING
  `;
}

export async function followedTarget(prisma: PrismaClient, actor: PilotActor, id: string) {
  const [target] = await prisma.$queryRaw<(JohnnyChat & { enabledAt: Date })[]>`
    SELECT COALESCE(f.room_id::text, f.thread_id) AS id,
      CASE WHEN f.room_id IS NULL THEN 'native' ELSE 'room' END AS kind,
      f.enabled_at AS "enabledAt"
    FROM koala_johnny_followed f LEFT JOIN threads t ON t.id = f.thread_id
    WHERE f.space_id = ${actor.spaceId} AND
      (f.room_id::text = ${id} OR f.thread_id = ${id} OR t."groupId" = ${id})
  `;
  return found(target);
}

export async function readFollowedChat(
  prisma: PrismaClient,
  actor: PilotActor,
  id: string,
  last: number,
) {
  const target = await followedTarget(prisma, actor, id);
  const rows =
    target.kind === "room"
      ? (
          await roomMessages(
            prisma,
            { ...actor, name: "Johnny" },
            target.id,
            last,
            undefined,
            target.enabledAt,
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
            where: { threadId: target.id, createdAt: { gte: target.enabledAt } },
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
  // Recheck the opt-in before returning decoded text.
  if (!(await followState(prisma, target))) found(undefined);
  await requireReviewer(prisma, actor);
  const [chat] =
    target.kind === "room"
      ? await prisma.$queryRaw<
          { name: string }[]
        >`SELECT name FROM koala_pilot_chats WHERE id = ${target.id}::uuid`
      : await prisma.$queryRaw<
          { name: string }[]
        >`SELECT g.name FROM chat_groups g JOIN threads t ON t."groupId" = g.id WHERE t.id = ${target.id}`;
  await audit(actor, "koala.johnny.read_chat", target.id);
  return {
    chat: { threadId: target.id, kind: "group", label: found(chat).name, chatLink: null },
    messages: rows.map((row) => ({
      ...row,
      at: row.at.toISOString(),
      text: redactSecrets(row.text, []),
      runError: null,
      steps: [],
    })),
  };
}
